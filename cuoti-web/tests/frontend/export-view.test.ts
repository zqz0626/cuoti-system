import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import { nextTick } from 'vue'
import DataExportView from '../../web/src/views/DataExportView.vue'
import { exportPageState } from '../../web/src/lib/export-store'
import {
  defaultPdfFilter,
  defaultPrivacy,
  defaultProfileFilter,
  defaultStudentFilter,
  defaultWrongFilter,
  defaultExportSwitches,
  emptyImportSelection,
} from '../../web/src/lib/export-options'
import { session } from '../../web/src/lib/session'

const catalog = {
  fields: [
    { id: 'student', label: '学生', fields: [
      { key: 'student.name', label: '学生姓名', required: true },
      { key: 'student.grade', label: '年级', required: true },
      { key: 'student.group', label: '分组 / 班级', required: true },
    ] },
    { id: 'card', label: '题库', fields: [
      { key: 'card.question', label: '题目', required: true },
      { key: 'card.topic', label: '专题' },
      { key: 'card.tags', label: '标签' },
    ] },
  ],
  students: [
    { id: 's1', name: '张三', grade: '七年级', group: '一班', cardCount: 1, wrongCardCount: 1, similarCardCount: 0, paperCount: 1, reportCount: 0, profileCount: 1, documentCount: 0, importedFileCount: 0 },
    { id: 's2', name: '李四', grade: '八年级', group: '', cardCount: 0, wrongCardCount: 0, similarCardCount: 0, paperCount: 0, reportCount: 0, profileCount: 0, documentCount: 0, importedFileCount: 0 },
  ],
  cards: [
    { id: 'c1', student: '张三', grade: '七年级', group: '一班', date: '2026-12-01', type: 'wrong', topic: '代数', point: '方程', cause: '粗心', difficulty: '中', status: '已分析', tags: ['期中'], source: '试卷', preview: '解方程 x+1=2' },
    { id: 'c2', student: '张三', grade: '七年级', group: '一班', date: '2026-12-02', type: 'similar', topic: '代数', preview: '同类型题' },
  ],
  papers: [
    { id: 'p1', title: '七年级期中组卷', date: '2026-12-03', student: '张三', itemCount: 3 },
  ],
  reports: [
    { id: 'r1', title: '12 月学习报告', student: '张三', createdAt: '2026-12-04T10:00:00.000Z' },
  ],
  profiles: [
    { id: 'pf1', title: '张三画像', student: '张三', grade: '七年级', confidence: '高', summary: '基础扎实', createdAt: '2026-12-05T10:00:00.000Z' },
  ],
  importedFiles: [
    { id: 'imp1', title: '旧试卷.pdf', kind: 'paper_pdf', student: '张三', createdAt: '2026-12-06T10:00:00.000Z' },
  ],
}

const preview = {
  token: 'tok-1',
  exportId: 'exp-1',
  exportedAt: '2026-12-20T10:00:00.000Z',
  sourceAccount: { accountId: 7, displayName: '来源老师' },
  students: [
    { id: 'student-1', name: '张三', grade: '七年级', group: '一班', wrongCardCount: 1, similarCardCount: 0, paperCount: 0, reportCount: 0, profileCount: 1 },
  ],
  cards: [
    {
      id: 'card-1', studentId: 'student-1', student: '张三', grade: '七年级', date: '2026-12-01', type: 'wrong', topic: '代数',
      preview: '解方程', questionDetail: '解方程 x+1=2，求 x', answer: 'x=1', analysis: '两边同时减 1', source: '期末试卷',
      tags: ['代数'], notes: '注意移项变号', imageCount: 1,
    },
  ],
  papers: [{
    id: 'paper-1', title: '组卷 A', student: '张三', itemCount: 2, scope: 'student', studentIds: ['student-1'],
    items: [
      { question: '第一题：1+1=?', topic: '有理数', point: '加法', date: '2026-12-01' },
      { question: '第二题：2+2=?', topic: '有理数' },
    ],
  }],
  reports: [{
    id: 'report-1', title: '学习报告 A', student: '张三', createdAt: '2026-12-04T10:00:00.000Z', studentIds: ['student-1'],
    period: { start: '2026-11-01', end: '2026-11-30' }, summary: '本月错题集中在方程。',
  }],
  documents: [
    { id: 'doc-1', title: '学习计划', type: '文档', kind: 'plan', student: '张三', createdAt: '2026-12-05T10:00:00.000Z', preview: '每天复习 10 分钟错题。', studentIds: ['student-1'] },
  ],
  importedFiles: [],
  pdfs: [{ id: 'pdf/paper-1.pdf', kind: 'paper_pdf', title: '组卷 A', student: '张三', companion: true, studentIds: ['student-1'] }],
  warnings: [],
}

interface Call { url: string; method: string; body: unknown }

let calls: Call[] = []

function jsonResponse(data: unknown): Response {
  return {
    ok: true,
    status: 200,
    headers: new Headers({ 'content-type': 'application/json' }),
    json: async () => ({ ok: true, data }),
  } as unknown as Response
}

function zipResponse(name: string): Response {
  return {
    ok: true,
    status: 200,
    headers: new Headers({ 'content-type': 'application/zip', 'content-disposition': `attachment; filename="${name}"` }),
    blob: async () => new Blob(['PK']),
  } as unknown as Response
}

function resetState(): void {
  Object.assign(exportPageState, {
    catalog: null,
    catalogLoading: false,
    catalogError: '',
    fieldsInitialized: false,
    selectedOptionalFields: [],
    privacy: defaultPrivacy(),
    switches: defaultExportSwitches(),
    studentFilter: defaultStudentFilter(),
    wrongFilter: defaultWrongFilter(),
    paperFilter: defaultPdfFilter(),
    reportFilter: defaultPdfFilter(),
    profileFilter: defaultProfileFilter(),
    selectedStudentIds: [],
    selectedCardIds: [],
    selectedPaperIds: [],
    selectedReportIds: [],
    selectedProfileIds: [],
    exportScopes: [],
    studentSubTab: 'students',
    message: null,
    busy: '',
    transferTargets: [],
    transferTargetsLoaded: false,
    transferTargetsLoading: false,
    transferTargetsError: '',
    transferTargetId: '',
    exportHistory: null,
    exportHistoryLoading: false,
    exportHistoryError: '',
    importHistory: null,
    importHistoryLoading: false,
    importHistoryError: '',
    historyMode: 'import',
    historyQuery: '',
    historyPage: 1,
    importPreview: null,
    importSelection: emptyImportSelection(),
    importBusy: false,
    importMode: 'preview',
  })
}

async function makeRouter() {
  const Dummy = { template: '<div />' }
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/export', component: Dummy },
      { path: '/login', component: Dummy },
      { path: '/:pathMatch(.*)*', component: Dummy },
    ],
  })
  await router.push('/export')
  await router.isReady()
  return router
}

beforeEach(() => {
  calls = []
  resetState()
  session.user = { id: 'u1', role: 'user', displayName: '老师' }
  document.body.innerHTML = ''
  Object.defineProperty(URL, 'createObjectURL', { value: vi.fn(() => 'blob:mock'), configurable: true })
  Object.defineProperty(URL, 'revokeObjectURL', { value: vi.fn(), configurable: true })
  Object.defineProperty(HTMLAnchorElement.prototype, 'click', { value: vi.fn(), configurable: true })
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const method = init?.method || 'GET'
    let body: unknown = undefined
    if (typeof init?.body === 'string') {
      try { body = JSON.parse(init.body) } catch { body = init.body }
    } else if (init?.body) {
      body = init.body
    }
    calls.push({ url, method, body })
    if (url === '/api/data/export/catalog') return jsonResponse(catalog)
    if (url === '/api/data/export/history') return jsonResponse({ exports: [{ id: 'e1', exportId: 'exp-9', fileName: '导出包A.zip', kind: 'data', counts: { students: 1, cards: 2 }, createdAt: '2026-12-20T10:00:00.000Z' }] })
    if (url === '/api/data/import/history') return jsonResponse({ imports: [{ id: 'i1', exportId: 'imp-9', fileName: '导入包B.zip', importedAt: '2026-12-21T10:00:00.000Z', sourceAccount: { accountId: 7, displayName: '来源老师' }, counts: { students: 1, cards: 2 }, renamedStudents: [{ from: '张三', to: '张三（导入）' }] }] })
    if (url === '/api/data/export') return zipResponse('cuoti-students-1-2026-12-30.zip')
    if (url === '/api/data/export/profiles') return zipResponse('cuoti-profiles-1-2026-12-30.zip')
    if (url === '/api/superadmin/users') return jsonResponse({ users: [
      { id: 'u1', accountId: 1, displayName: '超管', status: 'active' },
      { id: 'u2', accountId: 2, displayName: '接收老师', status: 'active' },
      { id: 'u3', accountId: 3, displayName: '停用老师', status: 'disabled' },
    ] })
    if (url === '/api/data/import/preview') return jsonResponse(preview)
    if (url === '/api/data/import/confirm') return jsonResponse({ exportId: 'exp-1', counts: { students: 1, cards: 1, papers: 1, reports: 1, profiles: 1, documents: 0, pdfs: 1 }, renamedStudents: [{ from: '张三', to: '张三（导入）' }] })
    if (url === '/api/data/transfer') return jsonResponse({ exportId: 'exp-t', counts: { students: 1, cards: 1, papers: 1, reports: 0, profiles: 1 }, targetAccountId: 2, targetDisplayName: '接收老师' })
    return jsonResponse({})
  }))
})

describe('DataExportView smoke', () => {
  it('选择导出内容：学生可单独导出，导入预览与历史记录正常', async () => {
    const router = await makeRouter()
    await router.replace({ query: { tab: 'students' } })
    const wrapper = mount(DataExportView, { global: { plugins: [router] }, attachTo: document.body })
    await flushPromises()
    await nextTick()

    // 旧地址 ?tab=students 会打开「导出」并预选学生，地址栏规范为 tab=export
    expect(router.currentRoute.value.query.tab).toBe('export')
    expect(wrapper.findAll('.cuoti-export-scopes .cuoti-export-scope-copy b').map(node => node.text())).toEqual(['学生', '题目', '组卷', '学习报告', '画像分析'])
    expect(wrapper.findAll('.cuoti-export-picker-tab').map(node => node.text())).toEqual(['学生'])
    expect(wrapper.find('[data-testid="export-picker-students"]').attributes('data-active')).toBe('true')
    expect(wrapper.find('[data-testid="students-panel"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="export-submit"]').attributes('disabled')).toBeDefined()
    expect(wrapper.find('[data-testid="transfer-card"]').exists()).toBe(false)

    // 勾选学生并导出
    const studentCheckboxes = wrapper.findAll('[data-testid="students-panel"] .cuoti-export-choice input[type="checkbox"]')
    expect(studentCheckboxes.length).toBe(2)
    await studentCheckboxes[0].setValue(true)
    await nextTick()
    expect(wrapper.text()).toContain('已选学生')
    expect(wrapper.find('[data-testid="export-selection-summary"]').text()).toContain('学生 1 名')
    await wrapper.find('[data-testid="export-submit"]').trigger('click')
    await flushPromises()
    const exportCall = calls.find(call => call.url === '/api/data/export')
    expect(exportCall?.method).toBe('POST')
    const payload = exportCall?.body as Record<string, unknown>
    expect(payload.studentIds).toEqual(['s1'])
    expect(payload.cardIds).toEqual([])
    expect(payload.paperIds).toEqual([])
    expect(payload.reportIds).toEqual([])
    expect(payload.fields).toEqual(['student.name', 'student.grade', 'student.group', 'card.question', 'card.topic', 'card.tags'])
    expect(payload.includeStudentCards).toBe(true)
    expect(payload.expandLinkedSimilar).toBe(true)
    expect((payload.privacy as Record<string, boolean>).anonymizeName).toBe(false)
    expect(wrapper.find('[data-testid="export-message"]').text()).toContain('导出包已生成并开始下载：学生 1 名')

    // 导入预览
    await wrapper.find('[data-testid="export-tab-import"]').trigger('click')
    await flushPromises()
    await nextTick()
    expect(router.currentRoute.value.query.tab).toBe('import')
    const fileInput = wrapper.find('input[type="file"]')
    const file = new File([new Uint8Array([1, 2, 3])], 'demo.zip', { type: 'application/zip' })
    Object.defineProperty(file, 'arrayBuffer', { value: async () => new Uint8Array([1, 2, 3]).buffer })
    Object.defineProperty(fileInput.element, 'files', { value: [file], configurable: true })
    await fileInput.trigger('change')
    await flushPromises()
    await nextTick()
    const modal = document.body.querySelector('[data-testid="import-preview"]')
    expect(modal).not.toBeNull()
    expect(modal?.textContent || '').toContain('确认导入内容')
    expect(modal?.textContent || '').toContain('来源账号 来源老师')
    // 导入前可以展开查看每条数据的具体信息
    expect(modal?.textContent || '').toContain('查看题目详情')
    expect(modal?.textContent || '').toContain('解方程 x+1=2，求 x')
    expect(modal?.textContent || '').toContain('x=1')
    expect(modal?.textContent || '').toContain('两边同时减 1')
    expect(modal?.textContent || '').toContain('注意移项变号')
    expect(modal?.textContent || '').toContain('查看组卷题目（2 道）')
    expect(modal?.textContent || '').toContain('第一题：1+1=?')
    expect(modal?.textContent || '').toContain('查看报告详情')
    expect(modal?.textContent || '').toContain('2026-11-01 至 2026-11-30')
    expect(modal?.textContent || '').toContain('本月错题集中在方程。')
    expect(modal?.textContent || '').toContain('查看文档摘要')
    expect(modal?.textContent || '').toContain('每天复习 10 分钟错题。')
    const previewCall = calls.find(call => call.url === '/api/data/import/preview')
    expect(previewCall).toBeTruthy()

    // 取消勾选第一道题（card-1），确认导入
    const boxes = Array.from(modal!.querySelectorAll('.cuoti-import-preview-section input[type="checkbox"]')) as HTMLInputElement[]
    expect(boxes.length).toBeGreaterThan(0)
    // 找到题目 section 里的 checkbox
    const cardSection = Array.from(modal!.querySelectorAll('.cuoti-import-preview-section')).find(section => (section.textContent || '').includes('题目'))!
    const cardBox = cardSection.querySelector('input[type="checkbox"]') as HTMLInputElement
    cardBox.checked = false
    cardBox.dispatchEvent(new Event('change', { bubbles: true }))
    await nextTick()
    expect((modal!.querySelector('.cuoti-import-selection-summary strong')?.textContent || '')).toContain('5 组')
    const confirmButton = modal!.querySelector('[data-testid="import-confirm"]') as HTMLButtonElement
    confirmButton.click()
    await flushPromises()
    const confirmCall = calls.find(call => call.url === '/api/data/import/confirm')
    const confirmBody = confirmCall?.body as { token: string; fileName: string; selection: Record<string, string[]> }
    expect(confirmBody.token).toBe('tok-1')
    expect(confirmBody.fileName).toBe('demo.zip')
    expect(confirmBody.selection.cardIds).toEqual([])
    expect(confirmBody.selection.studentIds).toEqual(['student-1'])
    expect(confirmBody.selection.paperIds).toEqual(['paper-1'])
    expect(confirmBody.selection.pdfFiles).toEqual(['pdf/paper-1.pdf'])
    expect(document.body.querySelector('[data-testid="import-preview"]')).toBeNull()
    expect(wrapper.find('[data-testid="export-message"]').text()).toContain('导入完成')

    // 历史记录
    await wrapper.find('[data-testid="export-tab-history"]').trigger('click')
    await flushPromises()
    await nextTick()
    expect(router.currentRoute.value.query.tab).toBe('history')
    expect(wrapper.text()).toContain('导入包B.zip')
    expect(wrapper.text()).toContain('同名改名')
    const modeButtons = wrapper.findAll('.cuoti-history-modes button')
    await modeButtons[1].trigger('click')
    await flushPromises()
    await nextTick()
    expect(wrapper.text()).toContain('导出包A.zip')

    wrapper.unmount()
  })

  it('题目 / 组卷 / 学习报告 / 画像分析：混合选择后一次导出', async () => {
    const router = await makeRouter()
    const wrapper = mount(DataExportView, { global: { plugins: [router] }, attachTo: document.body })
    await flushPromises()
    await nextTick()

    // 初始没有勾选任何内容：不显示挑选面板
    expect(wrapper.find('[data-testid="export-empty-hint"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="wrong-panel"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="export-options-modal"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="export-options-open"]').exists()).toBe(true)

    // 题目：勾选错题 + 同类型题
    await wrapper.find('[data-testid="export-scope-wrong"] input[type="checkbox"]').setValue(true)
    await nextTick()
    expect(wrapper.find('[data-testid="wrong-panel"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('解方程 x+1=2')
    const resultInputs = wrapper.findAll('[data-testid="wrong-panel"] .cuoti-export-result-pick input[type="checkbox"]')
    expect(resultInputs.length).toBe(1)
    await resultInputs[0].setValue(true)
    await nextTick()
    const typeSelect = wrapper.findAll('[data-testid="wrong-panel"] select').find(select => select.text().includes('同类型题'))!
    await typeSelect.setValue('similar')
    await nextTick()
    const similarInputs = wrapper.findAll('[data-testid="wrong-panel"] .cuoti-export-result-pick input[type="checkbox"]')
    expect(similarInputs.length).toBe(1)
    await similarInputs[0].setValue(true)

    // 组卷 / 学习报告
    await wrapper.find('[data-testid="export-scope-papers"] input[type="checkbox"]').setValue(true)
    await nextTick()
    expect(wrapper.find('[data-testid="export-picker-papers"]').attributes('data-active')).toBe('true')
    expect(wrapper.find('[data-testid="papers-panel"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="papers-panel"]').text()).toContain('七年级期中组卷')
    await wrapper.find('[data-testid="papers-panel"] .cuoti-export-pick-row input[type="checkbox"]').setValue(true)
    await wrapper.find('[data-testid="export-scope-reports"] input[type="checkbox"]').setValue(true)
    await nextTick()
    expect(wrapper.find('[data-testid="export-picker-reports"]').attributes('data-active')).toBe('true')
    expect(wrapper.find('[data-testid="reports-panel"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="reports-panel"]').text()).toContain('12 月学习报告')
    await wrapper.find('[data-testid="reports-panel"] .cuoti-export-pick-row input[type="checkbox"]').setValue(true)
    await nextTick()
    expect(wrapper.find('[data-testid="export-selection-summary"]').text()).toContain('题目 2 道')
    expect(wrapper.find('[data-testid="export-selection-summary"]').text()).toContain('组卷 1 份')
    expect(wrapper.find('[data-testid="export-selection-summary"]').text()).toContain('学习报告 1 份')

    // 匿名设置统一在导出字段面板里
    await wrapper.find('[data-testid="export-options-open"]').trigger('click')
    await nextTick()
    expect(document.body.querySelector('[data-testid="export-options-modal"]')).not.toBeNull()
    const privacyLabel = Array.from(document.body.querySelectorAll<HTMLElement>('[data-testid="export-options"] .cuoti-export-privacy-option'))
      .find(label => (label.textContent || '').includes('匿名学生姓名'))!
    const privacyInput = privacyLabel.querySelector('input[type="checkbox"]') as HTMLInputElement
    privacyInput.checked = true
    privacyInput.dispatchEvent(new Event('change', { bubbles: true }))
    await nextTick()
    const optionsDone = document.body.querySelector('[data-testid="export-options-modal"] .cuoti-export-modal-foot button') as HTMLButtonElement
    optionsDone.click()
    await nextTick()
    expect(document.body.querySelector('[data-testid="export-options-modal"]')).toBeNull()
    await wrapper.find('[data-testid="export-submit"]').trigger('click')
    await flushPromises()
    let exportCall = calls.filter(call => call.url === '/api/data/export').pop()
    let payload = exportCall?.body as Record<string, unknown>
    expect(payload.cardIds).toEqual(['c1', 'c2'])
    expect(payload.paperIds).toEqual(['p1'])
    expect(payload.reportIds).toEqual(['r1'])
    expect(payload.studentIds).toEqual([])
    expect(payload.expandLinkedSimilar).toBe(false)
    expect(payload.fields).toContain('card.topic')
    expect((payload.privacy as Record<string, boolean>).anonymizeName).toBe(true)
    expect(wrapper.find('[data-testid="export-message"]').text()).toContain('题目 2 道、组卷 1 份、学习报告 1 份')
    expect(calls.filter(call => call.url === '/api/data/export/profiles')).toHaveLength(0)

    // 清空已选后只导出画像分析
    await wrapper.findAll('[data-testid="export-actionbar"] button').find(button => button.text() === '清空已选')!.trigger('click')
    await nextTick()
    expect(wrapper.find('[data-testid="export-selection-summary"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="export-submit"]').attributes('disabled')).toBeDefined()
    await wrapper.find('[data-testid="export-scope-profiles"] input[type="checkbox"]').setValue(true)
    await nextTick()
    expect(wrapper.find('[data-testid="profiles-panel"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="profiles-panel"]').text()).toContain('张三画像')
    await wrapper.find('[data-testid="profiles-panel"] .cuoti-export-pick-row input[type="checkbox"]').setValue(true)
    await nextTick()
    await wrapper.find('[data-testid="export-submit"]').trigger('click')
    await flushPromises()
    let profilesCall = calls.filter(call => call.url === '/api/data/export/profiles').pop()
    expect(profilesCall?.body).toEqual({ profileIds: ['pf1'] })
    expect(calls.filter(call => call.url === '/api/data/export')).toHaveLength(1)

    // 画像分析与题目一起导出：一次点击，两个导出包
    // 切回题目分类，再与画像分析一起导出
    await wrapper.find('[data-testid="export-picker-wrong"]').trigger('click')
    await nextTick()
    await wrapper.find('[data-testid="wrong-panel"] .cuoti-export-result-pick input[type="checkbox"]').setValue(true)
    await nextTick()
    await wrapper.find('[data-testid="export-submit"]').trigger('click')
    await flushPromises()
    exportCall = calls.filter(call => call.url === '/api/data/export').pop()
    profilesCall = calls.filter(call => call.url === '/api/data/export/profiles').pop()
    expect((exportCall?.body as Record<string, unknown>).cardIds).toEqual(['c2'])
    expect(profilesCall?.body).toEqual({ profileIds: ['pf1'] })
    expect(wrapper.find('[data-testid="export-message"]').text()).toContain('画像分析单独成包')

    wrapper.unmount()
  })

  it('超级管理员：隐藏学习报告与画像分析，加载账号并复制所选', async () => {
    session.user = { id: 'u1', role: 'super_admin', displayName: '超管' }
    // 旧地址传入 reports 也会回到导出，且不会启用超管不可见的内容
    const router = await makeRouter()
    await router.replace({ query: { tab: 'reports' } })
    const wrapper = mount(DataExportView, { global: { plugins: [router] }, attachTo: document.body })
    await flushPromises()
    await nextTick()
    expect(router.currentRoute.value.query.tab).toBe('export')
    expect(wrapper.findAll('.cuoti-export-scopes .cuoti-export-scope-copy b').map(node => node.text())).toEqual(['学生', '题目', '组卷'])
    expect(wrapper.find('[data-testid="export-scope-reports"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="export-scope-profiles"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="students-panel"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="transfer-card"]').exists()).toBe(false)
    await wrapper.find('[data-testid="transfer-open"]').trigger('click')
    await nextTick()
    const transferCard = document.body.querySelector('[data-testid="transfer-card"]') as HTMLElement
    expect(transferCard).not.toBeNull()
    const options = Array.from(transferCard.querySelectorAll('option'))
    const optionTexts = options.map(option => (option.textContent || '').trim())
    expect(optionTexts).toContain('ID 2 · 接收老师')
    expect(optionTexts.some(text => text.includes('停用老师'))).toBe(false)

    await wrapper.find('[data-testid="export-scope-students"] input[type="checkbox"]').setValue(true)
    await nextTick()
    await wrapper.findAll('[data-testid="students-panel"] .cuoti-export-choice input[type="checkbox"]')[0].setValue(true)
    const targetSelect = transferCard.querySelector('select') as HTMLSelectElement
    targetSelect.value = 'u2'
    targetSelect.dispatchEvent(new Event('change', { bubbles: true }))
    await nextTick()
    ;(transferCard.querySelector('[data-testid="transfer-submit"]') as HTMLButtonElement).click()
    await flushPromises()
    const transferCall = calls.find(call => call.url === '/api/data/transfer')
    const body = transferCall?.body as Record<string, unknown>
    expect(body.targetUserId).toBe('u2')
    expect(body.studentIds).toEqual(['s1'])
    expect(body.cardIds).toEqual([])
    expect(wrapper.find('[data-testid="export-message"]').text()).toContain('已直接复制给账号 ID 2（接收老师）')

    wrapper.unmount()
  })

  it('导入导出只有 导出 / 导入 / 历史记录 三种模式，不再有后台任务', async () => {
    const router = await makeRouter()
    await router.replace({ query: { tab: 'tasks' } })
    const wrapper = mount(DataExportView, { global: { plugins: [router] }, attachTo: document.body })
    await flushPromises()
    await nextTick()
    // 旧的 tasks 参数会回到导出页（不预选任何内容）并写回地址栏
    expect(router.currentRoute.value.query.tab).toBe('export')
    expect(wrapper.findAll('.cuoti-export-mode-tabs .cuoti-export-tab').map(node => node.text())).toEqual(['导出', '导入', '历史记录'])
    expect(wrapper.find('[data-testid="export-scope-card"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="export-empty-hint"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="export-picker-area"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="export-tab-tasks"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="tasks-view"]').exists()).toBe(false)
    wrapper.unmount()
  })
})
