/** 与旧版 public/app.js 兼容的轻量 Markdown 渲染（帮助文档、报告/题卡正文共用）。 */

export function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, char => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char] || char
  ))
}

export function normalizeAssetPath(value: unknown): string {
  const out: string[] = []
  for (const part of String(value ?? '').replace(/\\/g, '/').split('/')) {
    if (!part || part === '.') continue
    if (part === '..') out.pop()
    else out.push(part)
  }
  return out.join('/')
}

export function assetUrl(src: unknown, baseDir = ''): string {
  const value = String(src ?? '').trim()
  if (!value) return ''
  if (/^(?:https?:)?\/\//i.test(value) || /^data:image\//i.test(value)) return escapeHtml(value)
  if (/^\/api\/asset\?/i.test(value)) return value
  const raw = value.startsWith('/') ? value.slice(1) : `${baseDir ? `${baseDir}/` : ''}${value}`
  return `/api/asset?path=${encodeURIComponent(normalizeAssetPath(raw))}`
}

export function inlineMarkdown(text: unknown, baseDir = ''): string {
  return escapeHtml(String(text ?? ''))
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (_all, alt: string, src: string) => {
      const url = assetUrl(src, baseDir)
      return `<img class="cuoti-inline-image" src="${url}" alt="${alt}" loading="lazy" data-zoom-src="${url}" data-zoom-alt="${alt}">`
    })
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '<span class="cuoti-link">$1</span>')
}

/** 旧版 markdown() 的完整移植：标题(1-3)、段落、列表、代码块、引用、分隔线、行内语法。 */
export function renderMarkdown(text: unknown, baseDir = ''): string {
  const lines = String(text ?? '').replace(/\r\n/g, '\n').split('\n')
  const out: string[] = []
  let para: string[] = []
  let list: { type: 'ul' | 'ol'; items: string[] } | null = null
  let code: string[] | null = null
  const flushPara = () => {
    if (para.length) {
      out.push(`<p>${inlineMarkdown(para.join(' '), baseDir)}</p>`)
      para = []
    }
  }
  const flushList = () => {
    if (list) {
      out.push(`<${list.type}>${list.items.map(item => `<li>${inlineMarkdown(item, baseDir)}</li>`).join('')}</${list.type}>`)
      list = null
    }
  }
  for (const raw of lines) {
    const line = raw.trimEnd()
    if (code) {
      if (/^```/.test(line)) {
        out.push(`<pre><code>${escapeHtml(code.join('\n'))}</code></pre>`)
        code = null
      } else {
        code.push(raw)
      }
      continue
    }
    if (/^```/.test(line)) { flushPara(); flushList(); code = []; continue }
    if (!line.trim()) { flushPara(); flushList(); continue }
    const heading = /^(#{1,3})\s+(.*)$/.exec(line)
    if (heading) {
      flushPara(); flushList()
      const level = heading[1].length
      out.push(`<h${level}>${inlineMarkdown(heading[2], baseDir)}</h${level}>`)
      continue
    }
    if (/^---+$/.test(line.trim())) { flushPara(); flushList(); out.push('<hr>'); continue }
    const quote = /^>\s?(.*)$/.exec(line)
    if (quote) { flushPara(); flushList(); out.push(`<blockquote>${inlineMarkdown(quote[1], baseDir)}</blockquote>`); continue }
    const li = /^[-*]\s+(.*)$/.exec(line)
    const oli = /^\d+\.\s+(.*)$/.exec(line)
    const listItem = li || oli
    if (listItem) {
      flushPara()
      const type = li ? 'ul' : 'ol'
      if (!list || list.type !== type) { flushList(); list = { type, items: [] } }
      list!.items.push(listItem[1])
      continue
    }
    flushList()
    para.push(line.trim())
  }
  flushPara(); flushList()
  if (code) out.push(`<pre><code>${escapeHtml(code.join('\n'))}</code></pre>`)
  return out.join('')
}

/** 按二级标题把文档切成小节（帮助搜索用）；每节含标题与 Markdown 正文。 */
export function splitMarkdownSections(text: unknown): Array<{ heading: string; body: string }> {
  const source = String(text ?? '').replace(/\r\n/g, '\n')
  const sections: Array<{ heading: string; body: string }> = []
  const lines = source.split('\n')
  let current: { heading: string; lines: string[] } | null = null
  const preamble: string[] = []
  for (const line of lines) {
    const heading = /^##\s+(.*)$/.exec(line)
    if (heading) {
      if (current) sections.push({ heading: current.heading, body: current.lines.join('\n') })
      current = { heading: heading[1].trim(), lines: [] }
    } else if (current) {
      current.lines.push(line)
    } else {
      preamble.push(line)
    }
  }
  if (preamble.some(line => line.trim())) {
    sections.unshift({ heading: '', body: preamble.join('\n') })
  }
  if (current) sections.push({ heading: current.heading, body: current.lines.join('\n') })
  if (!sections.length) sections.push({ heading: '', body: source })
  return sections
}
