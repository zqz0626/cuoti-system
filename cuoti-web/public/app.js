const content = document.getElementById('content')
const modalRoot = document.getElementById('modal-root')
const lightboxRoot = document.getElementById('lightbox-root')
const sidebar = document.querySelector('.cuoti-sidebar')
const viewTitle = document.getElementById('view-title')
const helpButton = document.getElementById('help-button')
const rootLabel = document.getElementById('root-label')
const themeButton = document.getElementById('theme-toggle')
const themeLabel = document.getElementById('theme-label')
const themeIcon = document.getElementById('theme-icon')

const SUN_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>'
const MOON_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20.5 14.5A8.5 8.5 0 1 1 9.5 3.5a7 7 0 0 0 11 11Z"/></svg>'

function applyTheme(theme, persist = true) {
  const light = theme === 'light'
  document.documentElement.dataset.theme = light ? 'light' : 'dark'
  themeLabel.textContent = light ? '深色' : '浅色'
  themeIcon.innerHTML = light ? MOON_ICON : SUN_ICON
  themeButton.setAttribute('aria-label', light ? '切换到深色' : '切换到浅色')
  if (persist) {
    try { localStorage.setItem('cuoti-theme-v2', light ? 'light' : 'dark') } catch (_) {}
  }
}

const STUDENT_PAGE_SIZES = [5, 8, 10, 20]
const ERROR_PAGE_SIZES = [10, 20, 50]
const RECORD_PAGE_SIZES = [5, 10, 20]

function savedPageSizes() {
  try {
    const value = JSON.parse(localStorage.getItem('cuoti-page-sizes') || '{}')
    return {
      student: STUDENT_PAGE_SIZES.includes(Number(value.student)) ? Number(value.student) : 8,
      error: ERROR_PAGE_SIZES.includes(Number(value.error)) ? Number(value.error) : 20,
      records: RECORD_PAGE_SIZES.includes(Number(value.records)) ? Number(value.records) : 5,
    }
  } catch (_) {
    return { student: 8, error: 20, records: 5 }
  }
}

const initialPageSizes = savedPageSizes()

function savePageSizes() {
  try {
    localStorage.setItem('cuoti-page-sizes', JSON.stringify({
      student: state.studentPageSize,
      error: state.errorPageSize,
      records: state.studentRecordPageSize,
    }))
  } catch (_) {}
}

const state = {
  data: null,
  error: '',
  loading: true,
  view: 'overview',
  query: '',
  studentFilter: 'all',
  studentPage: 1,
  studentPageSize: initialPageSizes.student,
  studentRecordPage: 1,
  studentRecordPageSize: initialPageSizes.records,
  errorFilter: 'all',
  errorPage: 1,
  errorPageSize: initialPageSizes.error,
  selectedStudent: '',
  cardList: [],
  cardNavQuery: '',
  help: null,
  helpLoading: false,
  selected: '',
}

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function fmt(n) {
  return new Intl.NumberFormat('zh-CN').format(Number(n) || 0)
}

function icon(kind) {
  const paths = {
    users: ['M8 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z', 'M2.5 19c.5-3.2 2.6-5 5.5-5s5 1.8 5.5 5', 'M14 5.5a3 3 0 0 1 0 5.8', 'M15.5 14.5c2.4.3 4 2 4.4 4.5'],
    book: ['M4 4.5h11a3 3 0 0 1 3 3V20H7a3 3 0 0 1-3-3V4.5Z', 'M7 4.5V20', 'M11 9h4'],
    week: ['M4 6.5h16v13H4z', 'M4 10h16', 'M8 3.5v5M16 3.5v5', 'M8 14h3M13 14h3'],
    alert: ['M12 3.5 21 20H3L12 3.5Z', 'M12 9v5', 'M12 17.2v.3'],
  }
  const d = (paths[kind] || paths.book).map(p => `<path d="${p}"/>`).join('')
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`
}

function normalizeAssetPath(value) {
  const out = []
  for (const part of String(value || '').replace(/\\/g, '/').split('/')) {
    if (!part || part === '.') continue
    if (part === '..') out.pop()
    else out.push(part)
  }
  return out.join('/')
}

function assetUrl(src, baseDir = '') {
  const value = String(src || '').trim()
  if (!value) return ''
  if (/^(?:https?:)?\/\//i.test(value) || /^data:image\//i.test(value)) return esc(value)
  if (/^\/api\/asset\?/i.test(value)) return value
  const raw = value.startsWith('/') ? value.slice(1) : `${baseDir ? `${baseDir}/` : ''}${value}`
  return `/api/asset?path=${encodeURIComponent(normalizeAssetPath(raw))}`
}

function mediaHtml(images, label = '题图 / 图片', body = '') {
  const extras = (images || []).filter(image => !body.includes(image.name))
  if (!extras.length) return ''
  return `<div class="cuoti-media-block"><div class="cuoti-media-label">${esc(label)} ${extras.length}</div><div class="cuoti-media">${extras.map(image => {
    const url = assetUrl(image.path)
    return `<button class="cuoti-media-item" type="button" data-zoom-src="${url}" data-zoom-alt="${esc(image.name)}"><img src="${url}" alt="${esc(image.name)}" loading="lazy"></button>`
  }).join('')}</div></div>`
}

function inline(text, baseDir = '') {
  return esc(text)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (_, alt, src) => {
      const url = assetUrl(src, baseDir)
      return `<img class="cuoti-inline-image" src="${url}" alt="${alt}" loading="lazy" data-zoom-src="${url}" data-zoom-alt="${alt}">`
    })
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '<span class="cuoti-link">$1</span>')
}

function markdown(text, baseDir = '') {
  const lines = String(text || '').replace(/\r\n/g, '\n').split('\n')
  const out = []
  let para = []
  let list = null
  let code = null
  const flushPara = () => {
    if (para.length) { out.push(`<p>${inline(para.join(' '), baseDir)}</p>`); para = [] }
  }
  const flushList = () => {
    if (list) { out.push(`<${list.type}>${list.items.map(item => `<li>${inline(item, baseDir)}</li>`).join('')}</${list.type}>`); list = null }
  }
  for (const raw of lines) {
    const line = raw.trimEnd()
    if (code) {
      if (/^```/.test(line)) { out.push(`<pre><code>${esc(code.join('\n'))}</code></pre>`); code = null } else code.push(raw)
      continue
    }
    if (/^```/.test(line)) { flushPara(); flushList(); code = []; continue }
    if (!line.trim()) { flushPara(); flushList(); continue }
    const heading = /^(#{1,3})\s+(.*)$/.exec(line)
    if (heading) { flushPara(); flushList(); const level = heading[1].length; out.push(`<h${level}>${inline(heading[2], baseDir)}</h${level}>`); continue }
    if (/^---+$/.test(line.trim())) { flushPara(); flushList(); out.push('<hr>'); continue }
    const quote = /^>\s?(.*)$/.exec(line)
    if (quote) { flushPara(); flushList(); out.push(`<blockquote>${inline(quote[1], baseDir)}</blockquote>`); continue }
    const li = /^[-*]\s+(.*)$/.exec(line)
    const oli = /^\d+\.\s+(.*)$/.exec(line)
    if (li || oli) {
      flushPara()
      const type = li ? 'ul' : 'ol'
      if (!list || list.type !== type) { flushList(); list = { type, items: [] } }
      list.items.push((li || oli)[1])
      continue
    }
    flushList()
    para.push(line.trim())
  }
  flushPara(); flushList()
  if (code) out.push(`<pre><code>${esc(code.join('\n'))}</code></pre>`)
  return out.join('')
}

function nameTone(name) {
  let hash = 0
  for (const char of String(name || '')) hash = (hash * 31 + char.codePointAt(0)) % 997
  return (hash % 4) + 1
}

function metric(label, value, note, kind) {
  return `<div class="cuoti-stat" data-kind="${esc(kind)}">
    <div class="cuoti-stat-top"><span class="cuoti-stat-icon">${icon(kind)}</span>${esc(label)}</div>
    <div class="cuoti-stat-value">${fmt(value)}</div>
    <div class="cuoti-stat-note">${esc(note)}</div>
  </div>`
}

function trendHtml(trend) {
  const total = trend.reduce((sum, item) => sum + item.count, 0)
  const max = Math.max(1, ...trend.map(item => item.count))
  const avg = trend.length ? total / trend.length : 0
  return `<div class="cuoti-panel">
    <div class="cuoti-panel-head"><h3>最近 8 周新增错题</h3><span>8 周共 ${total} 道 · 周均 ${avg.toFixed(1)} 道</span></div>
    <div class="cuoti-trend-wrap">
      ${trend.map((item, index) => `<div class="cuoti-trend-col">
        <div class="cuoti-trend-count">${item.count || ''}</div>
        <div class="cuoti-trend-track"><div class="cuoti-trend-bar" ${index === trend.length - 1 ? 'data-current="true"' : ''} style="height:${Math.max(3, item.count / max * 100)}%"></div></div>
        <div class="cuoti-trend-label">${esc(item.label)}</div>
      </div>`).join('')}
    </div>
  </div>`
}

function barsHtml(title, hint, items, color) {
  const max = Math.max(1, ...items.map(item => item.count))
  const total = items.reduce((sum, item) => sum + item.count, 0) || 1
  return `<div class="cuoti-panel">
    <div class="cuoti-panel-head"><h3>${esc(title)}</h3><span>${esc(hint)}</span></div>
    ${items.length === 0 ? '<div class="cuoti-stat-note">还没有数据</div>' : items.map((item, index) => `<div class="cuoti-rank-row">
      <div class="cuoti-rank">${String(index + 1).padStart(2, '0')}</div>
      <div>
        <div class="cuoti-rank-label"><span title="${esc(item.name)}">${esc(item.name)}</span><span>${item.count} · ${Math.round(item.count / total * 100)}%</span></div>
        <div class="cuoti-rank-track"><div class="cuoti-rank-fill" style="width:${Math.max(3, item.count / max * 100)}%;background:${color}"></div></div>
      </div>
    </div>`).join('')}
  </div>`
}

function cardRow(card) {
  return `<tr data-card="${esc(card.relPath)}">
    <td>${esc(card.date)}</td><td>${esc(card.student)}</td><td>${esc(card.topic)}</td><td>${esc(card.point || '—')}</td>
    <td>${esc(card.cause)}</td><td><span class="cuoti-pill" data-kind="${card.difficulty === '易' ? 'easy' : card.difficulty === '难' ? 'hard' : ''}">${esc(card.difficulty)}</span></td>
    <td>${fmt(card.reviewCount || 0)} 次</td><td><span class="cuoti-pill">${esc(card.status)}</span></td>
  </tr>`
}

function recentHtml(cards, limit, title = '最近错题') {
  const list = limit ? cards.slice(0, limit) : cards
  return `<div class="cuoti-panel">
    <div class="cuoti-panel-head"><h3>${esc(title)}</h3><span>点一行看题卡</span></div>
    ${list.length === 0 ? '<div class="cuoti-stat-note">还没有错题卡</div>' : `<div class="cuoti-table-wrap"><table class="cuoti-table">
      <thead><tr><th>日期</th><th>学生</th><th>专题</th><th>知识点</th><th>错因</th><th>难度</th><th>复习</th><th>状态</th></tr></thead>
      <tbody>${list.map(cardRow).join('')}</tbody>
    </table></div>`}
  </div>`
}

function overviewHtml(data) {
  const t = data.totals
  return `<div class="cuoti-stats-strip">
      ${metric('学生', t.students, '正在跟踪的学生', 'users')}
      ${metric('错题总数', t.cards, '已归档的错题卡', 'book')}
      ${metric('本周新增', t.thisWeek, '从周一开始统计', 'week')}
      ${metric('待分析', t.unanalyzed, '还没写完解析', 'alert')}
    </div>
    ${trendHtml(data.trend)}
    <div class="cuoti-cols">${barsHtml('专题分布', 'Top 8', data.topics, 'var(--cuoti-accent)')}${barsHtml('错因分布', 'Top 8', data.causes, 'var(--cuoti-muted)')}</div>
    ${recentHtml(data.recent, 5)}`
}

function allCards() {
  const list = []
  for (const student of state.data?.students || []) {
    for (const card of student.cards || []) {
      list.push({ ...card, studentName: student.name, grade: student.grade })
    }
  }
  return list.sort((a, b) => b.date.localeCompare(a.date) || a.studentName.localeCompare(b.studentName, 'zh-CN') || a.topic.localeCompare(b.topic, 'zh-CN'))
}

function cardNavMatches(card, query) {
  const q = query.trim().toLowerCase()
  if (!q) return true
  return [card.studentName, card.topic, card.point, card.cause, card.date, card.status, card.source]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
    .includes(q)
}

function cardNavList() {
  const all = state.cardList?.length ? state.cardList : allCards()
  const q = state.cardNavQuery.trim().toLowerCase()
  if (!q) return all
  return all.filter(card => cardNavMatches(card, q))
}

function cardNavHtml(path) {
  const list = cardNavList()
  const index = list.findIndex(card => card.relPath === path)
  const groups = []
  for (const card of list) {
    let group = groups.at(-1)
    if (!group || group.date !== card.date) {
      group = { date: card.date, cards: [] }
      groups.push(group)
    }
    group.cards.push(card)
  }
  return `<aside class="cuoti-card-nav" aria-label="题卡导航">
    <div class="cuoti-card-nav-head">
      <div class="cuoti-card-nav-title">题卡导航 <span>${list.length} 道</span></div>
      <div class="cuoti-card-nav-search">
        <input id="card-nav-search" type="search" value="${esc(state.cardNavQuery)}" placeholder="搜索学生 / 专题 / 错因" aria-label="搜索题卡导航">
      </div>
      <div class="cuoti-card-nav-actions">
        <button class="cuoti-btn cuoti-card-step" type="button" data-card-prev ${index <= 0 ? 'disabled' : ''}>← 上一张</button>
        <span class="cuoti-card-nav-page">${index >= 0 ? `${index + 1} / ${list.length}` : `— / ${list.length}`}</span>
        <button class="cuoti-btn cuoti-card-step" type="button" data-card-next ${index < 0 || index === list.length - 1 ? 'disabled' : ''}>下一张 →</button>
      </div>
      <div class="cuoti-card-nav-hint">键盘 ← → 切换</div>
    </div>
    <div class="cuoti-card-nav-list" id="card-nav-list">
      ${list.length === 0 ? '<div class="cuoti-card-nav-empty">没有匹配的题卡</div>' : groups.map(group => `<div class="cuoti-card-nav-group">
        <div class="cuoti-card-nav-date">${esc(group.date.slice(5))}</div>
        ${group.cards.map(card => `<button class="cuoti-card-nav-item" type="button" data-card-nav-item="${esc(card.relPath)}" data-active="${card.relPath === path ? 'true' : 'false'}" title="${esc(card.studentName)} · ${esc(card.topic)}">
          <span class="cuoti-card-nav-item-name">${esc(card.studentName)} · ${esc(card.topic)}</span>
          <span class="cuoti-card-nav-item-meta">${esc(card.point || card.cause || '')}</span>
        </button>`).join('')}
      </div>`).join('')}
    </div>
  </aside>`
}

function gradeGroup(grade) {
  const first = String(grade || '').charAt(0)
  return { 七: '七年级', 八: '八年级', 九: '九年级' }[first] || '其他'
}

function studentFilters() {
  const counts = new Map()
  for (const student of state.data.students) {
    const grade = gradeGroup(student.grade)
    counts.set(grade, (counts.get(grade) || 0) + 1)
  }
  const order = ['七年级', '八年级', '九年级', '其他']
  return [
    { id: 'all', label: '全部', count: state.data.students.length },
    ...[...counts.entries()]
      .sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0]))
      .map(([grade, count]) => ({ id: `grade:${grade}`, label: grade, count })),
  ]
}

function visibleStudents() {
  let list = state.data.students.slice()
  if (state.studentFilter.startsWith('grade:')) {
    const grade = state.studentFilter.slice('grade:'.length)
    list = list.filter(student => gradeGroup(student.grade) === grade)
  }
  list.sort((a, b) => b.lastDate.localeCompare(a.lastDate) || a.name.localeCompare(b.name, 'zh-CN'))
  return list
}

function searchMatches(query) {
  const q = query.trim().toLowerCase()
  if (!q) return []
  const matches = []
  for (const student of state.data.students) {
    const studentText = [student.name, student.grade, student.group].join(' ').toLowerCase()
    for (const card of student.cards || []) {
      const cardText = [student.name, student.grade, student.group, card.date, card.topic, card.point, card.cause, card.source, card.difficulty, card.status].join(' ').toLowerCase()
      if (studentText.includes(q) || cardText.includes(q)) matches.push({ student, card })
    }
  }
  matches.sort((a, b) => b.card.date.localeCompare(a.card.date))
  return matches
}

function studentIndexItem(student, active) {
  const analyzed = Math.max(0, student.count - student.unanalyzed)
  const progress = student.count ? Math.round(analyzed / student.count * 100) : 100
  return `<button class="cuoti-student-index-item" type="button" data-student-select="${esc(student.name)}" data-active="${active ? 'true' : 'false'}">
    <span class="cuoti-avatar" data-tone="${nameTone(student.name)}">${esc(student.name.slice(0, 1))}</span>
    <span class="cuoti-student-index-main">
      <span class="cuoti-student-index-name">${esc(student.name)}</span>
      <span class="cuoti-student-index-meta">${esc([student.grade, student.group].filter(Boolean).join(' · ') || '未分组')}</span>
      <span class="cuoti-student-index-progress"><i style="width:${progress}%${student.unanalyzed ? ';background:var(--cuoti-amber)' : ''}"></i></span>
    </span>
    <span class="cuoti-student-index-count"><b>${fmt(student.count)}</b><small>道</small></span>
  </button>`
}

function pageCount(total, size) {
  return Math.max(1, Math.ceil(total / size))
}

function clampPage(page, total, size) {
  return Math.min(Math.max(1, page), pageCount(total, size))
}

function pagerHtml(kind, page, pages, size, sizes, unit) {
  const controls = pages > 1
    ? `<div class="cuoti-pagination">
        <button class="cuoti-page-btn" type="button" data-${kind}-page="prev" ${page <= 1 ? 'disabled' : ''}>← 上一页</button>
        <span>${page} / ${pages}</span>
        <button class="cuoti-page-btn" type="button" data-${kind}-page="next" ${page >= pages ? 'disabled' : ''}>下一页 →</button>
      </div>`
    : ''
  return `<div class="cuoti-pager-row">
    <label class="cuoti-page-size">每页
      <select data-page-size="${kind}" aria-label="每页数量">
        ${sizes.map(value => `<option value="${value}"${value === size ? ' selected' : ''}>${value}</option>`).join('')}
      </select> ${unit}
    </label>
    ${controls}
  </div>`
}

function studentIndexHtml(list, active, searchMode, matchCount, page, pages) {
  const filters = studentFilters()
  return `<aside class="cuoti-student-index">
    <div class="cuoti-student-index-toolbar">
      ${searchMode
        ? `<div class="cuoti-student-search-mode"><b>搜索结果</b><span>${matchCount} 道</span></div>`
        : `<div class="cuoti-filter-chips">${filters.map(item => `<button class="cuoti-filter" type="button" data-student-filter="${item.id}" data-active="${state.studentFilter === item.id ? 'true' : 'false'}">${esc(item.label)} <b>${item.count}</b></button>`).join('')}</div>`}
    </div>
    <div class="cuoti-student-index-count">${searchMode ? `${matchCount} 道匹配` : `显示 ${list.length} / ${state.data.students.length}`}</div>
    <div class="cuoti-student-index-list">
      ${list.length === 0 ? '<div class="cuoti-empty-mini">没有匹配的学生</div>' : list.map(student => studentIndexItem(student, !searchMode && student.name === active)).join('')}
    </div>
    ${pagerHtml('student', page, pages, state.studentPageSize, STUDENT_PAGE_SIZES, '人')}
  </aside>`
}

function studentRecordHtml(card) {
  return `<button class="cuoti-student-record" type="button" data-card="${esc(card.relPath)}">
    <span class="cuoti-record-date">${esc(card.date.slice(5))}</span>
    <span class="cuoti-record-main"><b>${esc(card.topic)}</b><small>${esc(card.point || '未标知识点')}</small></span>
    <span class="cuoti-record-cause">${esc(card.cause)}</span>
    <span class="cuoti-record-review">复习 ${fmt(card.reviewCount || 0)}</span>
    <span class="cuoti-record-diff"><span class="cuoti-pill" data-kind="${card.difficulty === '易' ? 'easy' : card.difficulty === '难' ? 'hard' : ''}">${esc(card.difficulty)}</span></span>
  </button>`
}

function studentDetailHtml(student) {
  if (!student) return '<div class="cuoti-empty-mini">当前筛选没有学生，换个筛选条件试试。</div>'
  const analyzed = Math.max(0, student.count - student.unanalyzed)
  const progress = student.count ? Math.round(analyzed / student.count * 100) : 100
  const records = student.cards || []
  const recordPages = pageCount(records.length, state.studentRecordPageSize)
  state.studentRecordPage = clampPage(state.studentRecordPage, records.length, state.studentRecordPageSize)
  const recordPage = records.slice((state.studentRecordPage - 1) * state.studentRecordPageSize, state.studentRecordPage * state.studentRecordPageSize)
  return `<section class="cuoti-student-detail" id="student-detail">
    <div class="cuoti-profile">
      <div class="cuoti-avatar cuoti-avatar-large" data-tone="${nameTone(student.name)}">${esc(student.name.slice(0, 1))}</div>
      <div class="cuoti-profile-main">
        <h2>${esc(student.name)}</h2>
        <p>${esc([student.grade, student.group].filter(Boolean).join(' · ') || '未分组')} · 最近 ${esc(student.lastDate ? student.lastDate.slice(5) : '—')}</p>
      </div>
      <div class="cuoti-profile-stats">
        <div><b>${fmt(student.count)}</b><span>错题</span></div>
        <div><b>${fmt(student.unanalyzed)}</b><span>待分析</span></div>
        <div><b>${analyzed}</b><span>已解析</span></div>
        <div><b>${fmt(student.reviewTotal || 0)}</b><span>复习</span></div>
      </div>
    </div>
    <div class="cuoti-profile-progress">
      <div class="cuoti-student-progress-head"><span>解析进度</span><span>${analyzed} / ${student.count}</span></div>
      <div class="cuoti-student-progress-track"><div class="cuoti-student-progress-fill" style="width:${progress}%${student.unanalyzed ? ';background:var(--cuoti-amber)' : ''}"></div></div>
    </div>
    <div class="cuoti-profile-tags">${student.topics.map(topic => `<span class="cuoti-tag">${esc(topic.name)} ${topic.count}</span>`).join('')}${student.unanalyzed ? `<span class="cuoti-tag">待分析 ${student.unanalyzed}</span>` : ''}</div>
    <div class="cuoti-record-head"><h3>错题记录</h3><span>共 ${fmt(student.count)} 道</span></div>
    <div class="cuoti-record-list">${records.length ? recordPage.map(studentRecordHtml).join('') : '<div class="cuoti-empty-mini">还没有错题卡</div>'}</div>
    ${records.length ? `<div class="cuoti-record-pager">${pagerHtml('student-record', state.studentRecordPage, recordPages, state.studentRecordPageSize, RECORD_PAGE_SIZES, '道')}</div>` : ''}
  </section>`
}

function cardMetaTable(meta) {
  const cell = value => esc(value || '—')
  const cause = [meta.cause, meta.cause_2].filter(Boolean).join(' / ')
  return `<table class="cuoti-card-meta-table">
    <tbody>
      <tr><th>学生</th><td>${cell(meta.student)}</td><th>年级</th><td>${cell(meta.grade)}</td></tr>
      <tr><th>专题</th><td>${cell(meta.topic)}</td><th>知识点</th><td>${cell(meta.point)}</td></tr>
      <tr><th>错因</th><td>${cell(cause)}</td><th>难度</th><td>${cell(meta.difficulty)}</td></tr>
      <tr><th>复习</th><td>${fmt(Number(meta.review_count) || 0)} 次</td><th>状态</th><td>${cell(meta.status)}</td></tr>
      <tr><th>日期</th><td>${cell(meta.date)}</td><th>来源</th><td>${cell(meta.source)}</td></tr>
    </tbody>
  </table>`
}

function refreshStudentDetail() {
  const student = state.data?.students.find(item => item.name === state.selectedStudent)
  const detail = document.getElementById('student-detail')
  if (student && detail) detail.outerHTML = studentDetailHtml(student)
}

function searchPanelHtml(matches, query) {
  return `<section class="cuoti-student-detail">
    <div class="cuoti-search-summary"><div><h2>搜索结果</h2><p>关键词「${esc(query.trim())}」 · ${matches.length} 道错题</p></div></div>
    ${matches.length === 0 ? '<div class="cuoti-empty-mini">没有匹配的错题，换个学生名、专题或错因试试。</div>' : `<div class="cuoti-search-list">${matches.map(({ student, card }) => `<button class="cuoti-search-row" type="button" data-card="${esc(card.relPath)}">
      <span class="cuoti-avatar" data-tone="${nameTone(student.name)}">${esc(student.name.slice(0, 1))}</span>
      <span class="cuoti-search-main"><span class="cuoti-search-title">${esc(student.name)} · ${esc(card.topic)}${card.point ? ' · ' + esc(card.point) : ''}</span><span class="cuoti-search-meta">${esc(card.date)} · ${esc(card.cause)} · ${esc(card.status)}</span></span>
      <span class="cuoti-pill" data-kind="${card.difficulty === '易' ? 'easy' : card.difficulty === '难' ? 'hard' : ''}">${esc(card.difficulty)}</span>
    </button>`).join('')}</div>`}
  </section>`
}

function studentLayoutHtml() {
  const size = state.studentPageSize
  const query = state.query.trim()
  if (query) {
    const matches = searchMatches(query)
    const names = new Set(matches.map(item => item.student.name))
    const list = state.data.students.filter(student => names.has(student.name))
    const pages = pageCount(list.length, size)
    state.studentPage = clampPage(state.studentPage, list.length, size)
    const pageList = list.slice((state.studentPage - 1) * size, state.studentPage * size)
    return studentIndexHtml(pageList, '', true, matches.length, state.studentPage, pages) + searchPanelHtml(matches, query)
  }
  const list = visibleStudents()
  const pages = pageCount(list.length, size)
  state.studentPage = clampPage(state.studentPage, list.length, size)
  const pageList = list.slice((state.studentPage - 1) * size, state.studentPage * size)
  if (!pageList.some(student => student.name === state.selectedStudent)) state.selectedStudent = pageList[0]?.name || ''
  const selected = pageList.find(student => student.name === state.selectedStudent) || pageList[0] || null
  return studentIndexHtml(pageList, selected?.name || '', false, 0, state.studentPage, pages) + studentDetailHtml(selected)
}

function studentsHtml() {
  const data = state.data
  const total = data.students.reduce((sum, student) => sum + student.count, 0)
  const pending = data.students.reduce((sum, student) => sum + student.unanalyzed, 0)
  return `<div class="cuoti-student-layout" id="student-layout">${studentLayoutHtml()}</div>
  <div class="cuoti-page-summary">${data.students.length} 位学生 · ${total} 道错题${pending ? ` · ${pending} 道待分析` : ''} · 累计复习 ${fmt(data.totals.reviewTotal || 0)} 次</div>`
}

function errorFilters() {
  const cards = allCards()
  const counts = new Map()
  for (const card of cards) {
    const grade = gradeGroup(card.grade || card.studentGrade)
    counts.set(grade, (counts.get(grade) || 0) + 1)
  }
  const order = ['七年级', '八年级', '九年级', '其他']
  return [
    { id: 'all', label: '全部', count: cards.length },
    ...[...counts.entries()]
      .sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0]))
      .map(([grade, count]) => ({ id: `grade:${grade}`, label: grade, count })),
  ]
}

function errorCards() {
  const q = state.query.trim().toLowerCase()
  let list = allCards()
  if (state.errorFilter.startsWith('grade:')) {
    const grade = state.errorFilter.slice('grade:'.length)
    list = list.filter(card => gradeGroup(card.grade || card.studentGrade) === grade)
  }
  if (q) {
    list = list.filter(card => [card.student, card.topic, card.point, card.cause, card.source, card.date, card.status]
      .filter(Boolean)
      .join(' ')
      .toLowerCase()
      .includes(q))
  }
  return list
}

function errorSummaryText(list, all) {
  const reviewTotal = all.reduce((sum, card) => sum + (card.reviewCount || 0), 0)
  return `共 ${list.length} 道 · 累计复习 ${reviewTotal} 次`
}

function errorPageState() {
  const size = state.errorPageSize
  const all = allCards()
  const list = errorCards()
  const pages = pageCount(list.length, size)
  state.errorPage = clampPage(state.errorPage, list.length, size)
  return {
    all,
    list,
    pages,
    page: state.errorPage,
    pageList: list.slice((state.errorPage - 1) * size, state.errorPage * size),
  }
}

function errorsPageHtml() {
  const all = allCards()
  const filters = errorFilters()
  const statePage = errorPageState()
  return `<div class="cuoti-errors-page">
    <div class="cuoti-error-toolbar">
      <div class="cuoti-filter-chips">${filters.map(item => `<button class="cuoti-filter" type="button" data-error-filter="${item.id}" data-active="${state.errorFilter === item.id ? 'true' : 'false'}">${esc(item.label)} <b>${item.count}</b></button>`).join('')}</div>
      <span class="cuoti-error-count">${errorSummaryText(statePage.list, all)}</span>
    </div>
    <div class="cuoti-errors-body" id="errors-content">${recentHtml(statePage.pageList, null, '错题记录')}</div>
    <div class="cuoti-errors-pager" id="errors-pager">${pagerHtml('error', statePage.page, statePage.pages, state.errorPageSize, ERROR_PAGE_SIZES, '题')}</div>
  </div>`
}

function renderErrorsResults() {
  const statePage = errorPageState()
  const box = document.getElementById('errors-content')
  if (box) box.innerHTML = recentHtml(statePage.pageList, null, '错题记录')
  const pager = document.getElementById('errors-pager')
  if (pager) pager.innerHTML = pagerHtml('error', statePage.page, statePage.pages, state.errorPageSize, ERROR_PAGE_SIZES, '题')
  const count = document.querySelector('.cuoti-error-count')
  if (count) count.textContent = errorSummaryText(statePage.list, statePage.all)
}

function helpHtml() {
  if (state.helpLoading) return '<div class="cuoti-loading">正在读取帮助文档…</div>'
  if (state.help?.error) return `<div class="cuoti-error">${esc(state.help.error)}</div>`
  return `<div class="cuoti-help"><div class="cuoti-help-head"><h2>帮助中心</h2><p>不用离开看板。先看快速上手；难度和错因的标准也在下面，需要时直接查。</p></div>
    ${(state.help?.docs || []).map(doc => `<section class="cuoti-help-doc"><h2>${esc(doc.title)}</h2><div class="cuoti-md">${markdown(doc.content)}</div></section>`).join('')}</div>`
}

function emptyHtml() {
  return `<div class="cuoti-empty"><div class="cuoti-empty-icon">${icon('book')}</div><h2>还没有建错题库</h2><p>先在对话里让助手建立错题系统，再回来刷新。</p>
    <div class="cuoti-steps"><div class="cuoti-step"><b>1</b><span>在对话里发 <code>/错题 建库</code></span></div><div class="cuoti-step"><b>2</b><span>选位置、文件夹名、学生和分组方式</span></div><div class="cuoti-step"><b>3</b><span>回来点刷新，看板和题卡就会自动出现</span></div></div>
    <button class="cuoti-btn cuoti-primary" type="button" data-help>先看帮助</button></div>`
}

function render() {
  const data = state.data
  rootLabel.textContent = data?.configured ? data.root : '本地错题系统 · 只读'
  content.dataset.view = state.view
  document.querySelectorAll('[data-view]').forEach(button => {
    button.dataset.active = button.dataset.view === state.view ? 'true' : 'false'
  })
  viewTitle.textContent = { overview: '总览', students: '学生', recent: '错题', help: '帮助' }[state.view] || '总览'
  helpButton.dataset.active = state.view === 'help' ? 'true' : 'false'
  const searchSlot = document.getElementById('page-search-slot')
  if ((state.view === 'students' || state.view === 'recent') && data?.configured) {
    searchSlot.hidden = false
    const placeholder = state.view === 'students'
      ? '检索学生、专题、知识点、错因…'
      : '检索学生、专题、错因、日期…'
    searchSlot.innerHTML = `<div class="cuoti-search"><input id="page-search" value="${esc(state.query)}" placeholder="${placeholder}" aria-label="检索错题"><button type="button" data-clear-search ${state.query ? '' : 'hidden'}>清空</button></div>`
  } else {
    searchSlot.hidden = true
    searchSlot.innerHTML = ''
  }
  if (state.view === 'help') { content.innerHTML = helpHtml(); return }
  if (state.loading) { content.innerHTML = '<div class="cuoti-loading">正在读取错题库…</div>'; return }
  if (state.error) { content.innerHTML = `<div class="cuoti-error">${esc(state.error)}</div><button class="cuoti-btn" type="button" id="retry">重试</button>`; return }
  if (!data?.configured) { content.innerHTML = emptyHtml(); return }
  content.innerHTML = state.view === 'students' ? studentsHtml() : state.view === 'recent' ? errorsPageHtml() : overviewHtml(data)
  const search = document.getElementById('page-search')
  if (search) {
    search.addEventListener('input', event => {
      state.query = event.target.value
      state.studentPage = 1
      state.studentRecordPage = 1
      state.errorPage = 1
      if (state.view === 'students') {
        const layout = document.getElementById('student-layout')
        if (layout) layout.innerHTML = studentLayoutHtml()
      } else if (state.view === 'recent') {
        renderErrorsResults()
      }
      const clear = document.querySelector('[data-clear-search]')
      if (clear) clear.hidden = !state.query
    })
    document.querySelector('#page-search-slot [data-clear-search]')?.addEventListener('click', () => {
      state.query = ''
      state.studentPage = 1
      state.studentRecordPage = 1
      state.errorPage = 1
      render()
    })
  }
  content.querySelectorAll('[data-student-filter]').forEach(button => {
    button.addEventListener('click', () => {
      state.studentFilter = button.dataset.studentFilter
      state.studentPage = 1
      state.studentRecordPage = 1
      render()
    })
  })
  content.querySelectorAll('[data-error-filter]').forEach(button => {
    button.addEventListener('click', () => {
      state.errorFilter = button.dataset.errorFilter
      state.errorPage = 1
      render()
    })
  })
}

async function loadDashboard() {
  state.loading = true
  state.error = ''
  render()
  try {
    const response = await fetch('/api/dashboard', { cache: 'no-store' })
    const body = await response.json()
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    state.data = body.data
  } catch (error) {
    state.error = error.message || String(error)
  } finally {
    state.loading = false
    render()
  }
}

function showHelp() {
  state.view = 'help'
  if (state.help) render()
  else loadHelp()
}

async function loadHelp() {
  if (state.help) { render(); return }
  if (state.helpLoading) { render(); return }
  state.helpLoading = true
  render()
  try {
    const response = await fetch('/api/help', { cache: 'no-store' })
    const body = await response.json()
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    state.help = { docs: body.data.docs || [] }
  } catch (error) {
    state.help = { error: error.message || String(error), docs: [] }
  } finally {
    state.helpLoading = false
    render()
  }
}

async function openCard(path, options = {}) {
  if (!options.keepNavQuery) state.cardNavQuery = ''
  state.selected = path
  state.cardList = allCards()
  modalRoot.innerHTML = `<div class="cuoti-backdrop"><div class="cuoti-modal"><div class="cuoti-loading">正在读取题卡…</div></div></div>`
  try {
    const response = await fetch(`/api/card?path=${encodeURIComponent(path)}`, { cache: 'no-store' })
    const body = await response.json()
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    if (state.selected !== path) return
    const data = body.data
    const meta = data.meta || {}
    modalRoot.innerHTML = `<div class="cuoti-backdrop"><div class="cuoti-modal cuoti-card-modal"><div class="cuoti-card-shell">
      ${cardNavHtml(path)}
      <div class="cuoti-card-content">
        <div class="cuoti-modal-head"><div><div class="cuoti-modal-title">${esc(meta.topic || path)} · ${esc(meta.date || '')}</div><div class="cuoti-modal-sub">${esc(data.relPath)}</div></div><button class="cuoti-close" type="button" data-close-card aria-label="关闭">×</button></div>
        ${cardMetaTable(meta)}
        ${mediaHtml(data.images, '题图 / 图片', data.body)}
        <div class="cuoti-md">${markdown(data.body, data.dir)}</div>
        <div class="cuoti-similar"><h3>同类题（${data.similar.length}）</h3>${data.similar.length === 0 ? '<div class="cuoti-similar-empty">这道题还没有找过同类题。可以在对话里发 /错题 同类 学生名 专题。</div>' : data.similar.map(item => `<div class="cuoti-similar-item"><h4>${esc(item.name)}</h4>${mediaHtml(item.images, '同类题图片', item.body)}<div class="cuoti-md">${markdown(item.body, item.dir)}</div></div>`).join('')}</div>
      </div>
    </div></div></div>`
    modalRoot.querySelector('.cuoti-card-content')?.scrollTo(0, 0)
    const active = modalRoot.querySelector('.cuoti-card-nav-item[data-active="true"]')
    if (active) active.scrollIntoView({ block: 'nearest' })
  } catch (error) {
    if (state.selected !== path) return
    modalRoot.innerHTML = `<div class="cuoti-backdrop"><div class="cuoti-modal"><div class="cuoti-error">${esc(error.message || String(error))}</div><button class="cuoti-btn" type="button" data-close-card>关闭</button></div></div>`
  }
}

function navigateCard(delta) {
  const list = cardNavList()
  if (!list.length) return
  const index = list.findIndex(card => card.relPath === state.selected)
  if (index < 0) return
  const next = list[index + delta]
  if (next) openCard(next.relPath, { keepNavQuery: true })
}

function refreshCardNav() {
  const nav = modalRoot.querySelector('.cuoti-card-nav')
  if (!nav) return
  const input = nav.querySelector('#card-nav-search')
  const focused = document.activeElement === input
  const cursor = input?.selectionStart || 0
  nav.outerHTML = cardNavHtml(state.selected)
  if (focused) {
    const next = modalRoot.querySelector('#card-nav-search')
    if (next) {
      next.focus()
      next.setSelectionRange(cursor, cursor)
    }
  }
}

function closeCard() {
  state.selected = ''
  modalRoot.innerHTML = ''
}

function openLightbox(src, alt = '') {
  if (!src) return
  lightboxRoot.innerHTML = `<div class="cuoti-lightbox" data-close-lightbox><button class="cuoti-lightbox-close" type="button" data-close-lightbox aria-label="关闭图片">×</button><img src="${esc(src)}" alt="${esc(alt)}"></div>`
}

function closeLightbox() {
  lightboxRoot.innerHTML = ''
}

themeButton.addEventListener('click', () => {
  applyTheme(document.documentElement.dataset.theme === 'light' ? 'dark' : 'light')
})
applyTheme(document.documentElement.dataset.theme === 'light' ? 'light' : 'dark', false)

sidebar.addEventListener('click', event => {
  const button = event.target.closest('[data-view]')
  if (!button) return
  state.view = button.dataset.view
  if (state.view === 'help') showHelp()
  else render()
})

helpButton.addEventListener('click', showHelp)

document.getElementById('refresh').addEventListener('click', async () => {
  state.help = null
  await loadDashboard()
  if (state.view === 'help') showHelp()
})

content.addEventListener('change', event => {
  const select = event.target.closest('[data-page-size]')
  if (!select) return
  const size = Number(select.value)
  if (select.dataset.pageSize === 'student') {
    state.studentPageSize = size
    state.studentPage = 1
    savePageSizes()
    render()
    return
  }
  if (select.dataset.pageSize === 'student-record') {
    state.studentRecordPageSize = size
    state.studentRecordPage = 1
    savePageSizes()
    refreshStudentDetail()
    return
  }
  state.errorPageSize = size
  state.errorPage = 1
  savePageSizes()
  renderErrorsResults()
})

content.addEventListener('click', event => {
  const card = event.target.closest('[data-card]')
  if (card) { openCard(card.dataset.card); return }
  const studentPageButton = event.target.closest('[data-student-page]')
  if (studentPageButton) {
    state.studentPage += studentPageButton.dataset.studentPage === 'next' ? 1 : -1
    state.selectedStudent = ''
    state.studentRecordPage = 1
    render()
    return
  }
  const recordPageButton = event.target.closest('[data-student-record-page]')
  if (recordPageButton) {
    state.studentRecordPage += recordPageButton.dataset.studentRecordPage === 'next' ? 1 : -1
    refreshStudentDetail()
    return
  }
  const errorPageButton = event.target.closest('[data-error-page]')
  if (errorPageButton) {
    state.errorPage += errorPageButton.dataset.errorPage === 'next' ? 1 : -1
    renderErrorsResults()
    return
  }
  const studentButton = event.target.closest('[data-student-select]')
  if (studentButton) {
    const name = studentButton.dataset.studentSelect
    state.selectedStudent = name
    state.studentRecordPage = 1
    if (state.query) {
      state.query = ''
      render()
      return
    }
    const student = state.data.students.find(item => item.name === name)
    if (student) {
      const detail = document.getElementById('student-detail')
      if (detail) detail.outerHTML = studentDetailHtml(student)
      document.querySelectorAll('.cuoti-student-index-item').forEach(item => {
        item.dataset.active = item.dataset.studentSelect === name ? 'true' : 'false'
      })
    }
    return
  }
  if (event.target.closest('[data-help]')) { showHelp(); return }
  if (event.target.closest('[data-clear-search]')) { state.query = ''; render(); return }
  if (event.target.closest('#retry')) { loadDashboard() }
})

modalRoot.addEventListener('click', event => {
  const zoom = event.target.closest('[data-zoom-src]')
  if (zoom) { openLightbox(zoom.dataset.zoomSrc, zoom.dataset.zoomAlt || ''); return }
  if (event.target.closest('[data-card-prev]')) { navigateCard(-1); return }
  if (event.target.closest('[data-card-next]')) { navigateCard(1); return }
  const navItem = event.target.closest('[data-card-nav-item]')
  if (navItem) { openCard(navItem.dataset.cardNavItem, { keepNavQuery: true }); return }
  if (event.target.closest('[data-close-card]') || event.target.classList.contains('cuoti-backdrop')) closeCard()
})
modalRoot.addEventListener('input', event => {
  if (event.target.id !== 'card-nav-search') return
  state.cardNavQuery = event.target.value
  refreshCardNav()
})
lightboxRoot.addEventListener('click', event => {
  if (event.target.closest('[data-close-lightbox]')) closeLightbox()
})
window.addEventListener('keydown', event => {
  if (event.key === 'Escape') {
    if (lightboxRoot.childElementCount) closeLightbox()
    else closeCard()
    return
  }
  if (!modalRoot.childElementCount || event.target.tagName === 'SELECT' || event.target.tagName === 'INPUT') return
  if (event.key === 'ArrowLeft') { event.preventDefault(); navigateCard(-1) }
  if (event.key === 'ArrowRight') { event.preventDefault(); navigateCard(1) }
})

loadDashboard()
