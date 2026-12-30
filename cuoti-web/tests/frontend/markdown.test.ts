import { describe, expect, it } from 'vitest'
import { escapeHtml, renderMarkdown, splitMarkdownSections } from '../../web/src/lib/markdown'

describe('renderMarkdown（与旧版 app.js 的 markdown() 对齐）', () => {
  it('渲染标题、段落、粗体、行内代码与列表', () => {
    const html = renderMarkdown('# 标题\n\n第一段 **重点** 和 `code`\n\n- 项目一\n- 项目二\n\n1. 步骤一\n2. 步骤二')
    expect(html).toContain('<h1>标题</h1>')
    expect(html).toContain('<p>第一段 <strong>重点</strong> 和 <code>code</code></p>')
    expect(html).toContain('<ul><li>项目一</li><li>项目二</li></ul>')
    expect(html).toContain('<ol><li>步骤一</li><li>步骤二</li></ol>')
  })

  it('转义 HTML 并渲染代码块、引用与分隔线', () => {
    const html = renderMarkdown('```\n<script>alert(1)</script>\n```\n\n> 引用\n\n---')
    expect(html).toContain('<pre><code>&lt;script&gt;alert(1)&lt;/script&gt;</code></pre>')
    expect(html).toContain('<blockquote>引用</blockquote>')
    expect(html).toContain('<hr>')
    expect(html).not.toContain('<script>')
    expect(escapeHtml(`<a href="x">'&`)).toBe('&lt;a href=&quot;x&quot;&gt;&#39;&amp;')
  })

  it('按二级标题切分小节并保留文档前言', () => {
    const sections = splitMarkdownSections('# 使用说明\n\n简介\n\n## 一、录入\n\n内容一\n\n## 二、组卷\n\n内容二')
    expect(sections.map(section => section.heading)).toEqual(['', '一、录入', '二、组卷'])
    expect(sections[0].body).toContain('# 使用说明')
    expect(sections[1].body).toContain('内容一')
  })
})
