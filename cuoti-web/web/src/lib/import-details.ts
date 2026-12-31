import type { ImportPreviewData } from './export-options'

/**
 * 导入预览详情（纯前端）：不修改后端导入预览接口，在用户选择数据包后，
 * 由浏览器读取这份 ZIP 里的 cards.json / papers.json / reports.json / documents.json，
 * 按导入预览返回的顺序为每条记录补充题面、答案、解析、组卷题目、报告摘要和文档摘要。
 * ZIP 解析失败（不支持解压、条目缺失或 JSON 异常）时回退为原预览，不影响导入流程。
 */

interface ZipEntry {
  name: string
  method: number
  compressedSize: number
  dataOffset: number
}

export interface ImportDetailEntries {
  cards?: unknown[]
  papers?: unknown[]
  reports?: unknown[]
  documents?: unknown[]
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null
}

function rawText(value: unknown): string {
  return value === null || value === undefined ? '' : String(value).trim()
}

function firstText(...values: unknown[]): string {
  for (const value of values) {
    const text = rawText(value)
    if (text) return text
  }
  return ''
}

/** 压缩空白并截断（保留首尾内容）。 */
function excerpt(text: string, max: number): string {
  const clean = text.replace(/\s+/g, ' ').trim()
  return clean.length > max ? `${clean.slice(0, max)}…` : clean
}

/** 去掉 Markdown 记号，保留 “-”“+”“( )” 等数学符号。 */
function stripMarkdown(text: string): string {
  return text
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}#{1,6}\s*/gm, '')
    .replace(/\*\*|__|`/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/** 未截断的题面：优先 question，其次从 body 的“原题/题目”小节提取。 */
function rawQuestion(entry: Record<string, unknown> | null): string {
  if (!entry) return ''
  let text = rawText(entry.question)
  if (!text) {
    const body = rawText(entry.body)
    const match = body.match(/(?:^|\n)##\s*(?:原题|题目)[^\n]*\n+([\s\S]*?)(?=\n\s*\*\*|\n##\s|$)/)
    text = (match ? match[1] : body.replace(/^>\s*[^\n]*\n+/, '')).trim()
  }
  return stripMarkdown(text)
}

function readZipEntries(bytes: Uint8Array): ZipEntry[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let eocd = -1
  const stop = Math.max(0, bytes.length - 22 - 65535)
  for (let i = bytes.length - 22; i >= stop; i--) {
    if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break }
  }
  if (eocd < 0) throw new Error('不是有效的 ZIP 数据包')
  const count = view.getUint16(eocd + 10, true)
  const directoryOffset = view.getUint32(eocd + 16, true)
  const entries: ZipEntry[] = []
  let pointer = directoryOffset
  for (let index = 0; index < count; index++) {
    if (pointer + 46 > bytes.length || view.getUint32(pointer, true) !== 0x02014b50) break
    const method = view.getUint16(pointer + 10, true)
    const compressedSize = view.getUint32(pointer + 20, true)
    const nameLength = view.getUint16(pointer + 28, true)
    const extraLength = view.getUint16(pointer + 30, true)
    const commentLength = view.getUint16(pointer + 32, true)
    const localOffset = view.getUint32(pointer + 42, true)
    const name = new TextDecoder('utf-8').decode(bytes.subarray(pointer + 46, pointer + 46 + nameLength))
    if (localOffset + 30 <= bytes.length && view.getUint32(localOffset, true) === 0x04034b50) {
      const localNameLength = view.getUint16(localOffset + 26, true)
      const localExtraLength = view.getUint16(localOffset + 28, true)
      entries.push({ name, method, compressedSize, dataOffset: localOffset + 30 + localNameLength + localExtraLength })
    }
    pointer += 46 + nameLength + extraLength + commentLength
  }
  return entries
}

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') throw new Error('当前浏览器不支持解压该数据包')
  const copy = data.slice()
  const stream = new Blob([copy.buffer as ArrayBuffer]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
  const buffer = await new Response(stream).arrayBuffer()
  return new Uint8Array(buffer)
}

async function readZipJsonArray(bytes: Uint8Array, entries: ZipEntry[], wanted: string): Promise<unknown[]> {
  const entry = entries.find(item => item.name === wanted || item.name.endsWith(`/${wanted}`))
  if (!entry) return []
  const compressed = bytes.subarray(entry.dataOffset, entry.dataOffset + entry.compressedSize)
  let data: Uint8Array
  if (entry.method === 0) data = compressed
  else if (entry.method === 8) data = await inflateRaw(compressed)
  else return []
  try {
    const text = new TextDecoder('utf-8').decode(data).replace(/^\uFEFF/, '')
    const parsed = JSON.parse(text) as unknown
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

/** 从 ZIP 读取详情所需的 JSON 数组；文件缺失时对应数组为空。 */
export async function readImportDetailEntries(buffer: ArrayBuffer): Promise<ImportDetailEntries> {
  const bytes = new Uint8Array(buffer)
  const entries = readZipEntries(bytes)
  const [cards, papers, reports, documents] = await Promise.all([
    readZipJsonArray(bytes, entries, 'cards.json'),
    readZipJsonArray(bytes, entries, 'papers.json'),
    readZipJsonArray(bytes, entries, 'reports.json'),
    readZipJsonArray(bytes, entries, 'documents.json'),
  ])
  return { cards, papers, reports, documents }
}

/** 把 ZIP 里的原始数据按顺序合并进导入预览（纯函数，便于测试）。 */
export function applyImportDetails(preview: ImportPreviewData, zip: ImportDetailEntries): ImportPreviewData {
  const cards = (preview.cards || []).map((card, index) => {
    const raw = asRecord(zip.cards?.[index])
    if (!raw) return card
    const next = { ...card }
    const question = rawQuestion(raw)
    if (question) {
      next.questionDetail = question
      // 列表摘要用原始题面重算，避免旧预览把负号等数学符号误当 Markdown 去掉
      next.preview = question.length > 140 ? `${question.slice(0, 140)}…` : question
    }
    const body = rawText(raw.body)
    if (body) next.body = body
    const answer = rawText(raw.answer)
    if (answer) next.answer = answer
    const analysis = rawText(raw.analysis)
    if (analysis) next.analysis = analysis
    const source = rawText(raw.source)
    if (source) next.source = source
    const notes = rawText(raw.notes)
    if (notes) next.notes = notes
    if (Array.isArray(raw.tags)) next.tags = raw.tags.map(item => String(item))
    if (Array.isArray(raw.images)) next.imageCount = raw.images.length
    return next
  })

  const papers = (preview.papers || []).map((paper, index) => {
    const raw = asRecord(zip.papers?.[index])
    const rawItems = raw && Array.isArray(raw.items) ? raw.items : []
    const items = rawItems.map(value => {
      const item = asRecord(value)
      if (!item) return null
      const question = rawQuestion(item) || rawText(item.preview) || rawText(item.title)
      return {
        question: question ? excerpt(question, 200) : '',
        topic: rawText(item.topic),
        point: rawText(item.point),
        date: rawText(item.date),
      }
    }).filter((item): item is NonNullable<typeof item> => Boolean(item))
    return items.length ? { ...paper, items } : paper
  })

  const reports = (preview.reports || []).map((report, index) => {
    const raw = asRecord(zip.reports?.[index])
    if (!raw) return report
    const data = asRecord(raw.data)
    const summary = firstText(data?.summary, data?.conclusion, raw.summary)
    const next = { ...report }
    if (summary) next.summary = summary.length > 400 ? `${summary.slice(0, 400)}…` : summary
    const hasPeriod = next.period && typeof next.period === 'object' && Object.keys(next.period as object).length > 0
    if (!hasPeriod && data?.period) next.period = data.period
    return next
  })

  const documents = (preview.documents || []).map((document, index) => {
    const raw = asRecord(zip.documents?.[index])
    if (!raw) return document
    const data = asRecord(raw.data)
    const text = firstText(raw.preview, raw.summary, raw.content, raw.body,
      data?.summary, data?.content, data?.body, data?.text)
    return text ? { ...document, preview: excerpt(text, 240) } : document
  })

  return { ...preview, cards, papers, reports, documents }
}

/** 入口：读取数据包并补充详情；任何失败都返回原预览。 */
export async function enrichImportPreviewFromZip(buffer: ArrayBuffer, preview: ImportPreviewData): Promise<ImportPreviewData> {
  try {
    return applyImportDetails(preview, await readImportDetailEntries(buffer))
  } catch {
    return preview
  }
}
