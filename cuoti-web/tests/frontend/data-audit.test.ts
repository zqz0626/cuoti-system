import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import DataAuditView from '../../web/src/views/DataAuditView.vue'
import { session } from '../../web/src/lib/session'

const calls: string[] = []

function ok(data: unknown) {
  return Promise.resolve(new Response(JSON.stringify({ ok: true, data }), { status: 200, headers: { 'content-type': 'application/json' } }))
}

const account = {
  id: 'u_a', accountId: 2, displayName: '甲老师', email: 'a@example.com', role: 'user', status: 'active',
  createdAt: '2026-01-02T03:04:05.000Z', lastLoginAt: '2026-02-02T03:04:05.000Z',
  counts: { students: 1, cards: 2, wrongCards: 1, similarCards: 1, papers: 1, documents: 1, reports: 0, profiles: 0, importedFiles: 0 },
}

const overview = {
  kind: 'account', id: 'u_a', accountId: 2, displayName: '甲老师', email: 'a@example.com', status: 'active', role: 'user',
  createdAt: '2026-01-02T03:04:05.000Z', lastLoginAt: '', updatedAt: '',
  profile: { school: '一中', subject: '数学', contact: '', bio: '', birthday: '', hasAvatar: false },
  counts: { students: 1, cards: 2, wrongCards: 1, similarCards: 1, papers: 1, documents: 1, reports: 0, profiles: 0, importedFiles: 0, logs: 3, aiConfigs: 1 },
  ai: { available: true, activeConfigId: 'cfg1', configs: [{ id: 'cfg1', name: '默认配置', baseUrl: 'https://api.example.com/v1', model: 'gpt-x', hasKey: true }] },
  recentLogs: [{ key: 'account:1', source: 'account', event: 'login_success', eventLabel: '密码登录成功', description: '使用密码登录成功', at: '2026-02-02T03:04:05.000Z', actor: { id: 'u_a', accountId: 2, displayName: '甲老师' }, subject: { id: 'u_a', accountId: 2, displayName: '甲老师' }, direction: 'actor', details: { type: '', status: '', count: null, requestId: '', archiveId: '' } }],
  facets: { studentGrades: ['八上'], studentGroups: ['1班'], cardStudents: ['学生一'], cardTopics: ['代数'], blanks: { studentGroup: false, cardStudent: false } },
}

const cardRow = { id: 'c1', originalId: 'orig_c1', student: '学生一', date: '2026-02-01', type: 'wrong', topic: '代数', point: '方程', cause: '粗心', difficulty: '易', status: 'done', text: '解方程 x+1=2', imageCount: 0, reviewCount: 2, tags: ['计算'], source: '录入' }

function fetchMock(input: RequestInfo | URL) {
  const url = String(input)
  calls.push(url)
  if (url.startsWith('/api/superadmin/audit/accounts')) {
    return ok({ items: [account], total: 1, page: 1, pageSize: 10, totalPages: 1, totalAll: 3, totals: { accounts: 1, students: 1, cards: 2, papers: 1, documents: 1, importedFiles: 0 }, facets: { statuses: ['active', 'disabled'], roles: ['user', 'super_admin'] } })
  }
  if (url.startsWith('/api/superadmin/audit/account?')) {
    const params = new URLSearchParams(url.split('?')[1])
    const section = params.get('section')
    if (section === 'overview') return ok({ section: 'overview', overview })
    if (section === 'cards') return ok({ section: 'cards', items: [cardRow], total: 1, page: 1, pageSize: 10, totalPages: 1 })
    if (section === 'logs') return ok({ section: 'logs', items: overview.recentLogs, total: 1, page: 1, pageSize: 15, totalPages: 1, eventOptions: ['login_success'] })
    if (section === 'ai') return ok({ section: 'ai', items: [{ id: 'ai', available: true, configs: overview.ai.configs, activeConfigId: 'cfg1', prompts: { scenario: 'x', apiKey: 'secret' } }], total: 1, page: 1, pageSize: 1, totalPages: 1 })
    return ok({ section, items: [], total: 0, page: 1, pageSize: 10, totalPages: 1 })
  }
  if (url.startsWith('/api/superadmin/audit/account-item?')) {
    return ok({ _id: 'c1', student: '学生一', question: '解方程 x+1=2', myAnswer: 'x=2', correctAnswer: 'x=1', analysis: '移项', tags: ['计算'], ownerId: 'u_a', images: [] })
  }
  if (url === '/api/superadmin/data-audits') {
    return ok({ accounts: [], archives: [{ _id: 'audit_1', type: 'account_deleted', targetAccountId: 9, targetDisplayName: '乙老师', targetEmail: 'b@example.com', hostDisplayName: '管理员', counts: { students: 2, cards: 3, papers: 1, documents: 1, snapshots: 0 }, totalRecords: 7, createdAt: '2026-03-01T00:00:00.000Z' }], events: [] })
  }
  if (url.startsWith('/api/superadmin/audit/archive?')) {
    const params = new URLSearchParams(url.split('?')[1])
    if (params.get('section') === 'overview') {
      return ok({ section: 'overview', overview: { kind: 'archive', id: 'audit_1', accountId: 9, displayName: '乙老师', email: 'b@example.com', status: 'deleted', role: 'user', archivedAt: '2026-03-01T00:00:00.000Z', archivedBy: { id: 'u_admin', accountId: 1, displayName: '管理员' }, profile: null, counts: { students: 2, cards: 3, wrongCards: 3, similarCards: 0, papers: 1, documents: 1, reports: 0, profiles: 0, importedFiles: 0, logs: 2, aiConfigs: 0 }, recentLogs: [], facets: {} } })
    }
    return ok({ section: 'students', items: [{ id: 'rec1', originalId: 's_old', name: '旧学生', grade: '八上', group: '2班', createdAt: '2026-01-01T00:00:00.000Z' }], total: 1, page: 1, pageSize: 10, totalPages: 1 })
  }
  if (url.startsWith('/api/superadmin/audit/archive-item?')) {
    return ok({ _id: 's_old', name: '旧学生', grade: '八上', group: '2班', ownerId: 'u_old' })
  }
  if (url.startsWith('/api/superadmin/audit/logs')) {
    return ok({ items: [{ ...overview.recentLogs[0], source: 'data', event: 'data_exported', eventLabel: '导出数据包', description: '导出数据包（export_x）', direction: '', details: { type: '', status: '', count: null, requestId: '', archiveId: 'export_x', exportId: 'export_x', apiKey: 'secret' } }], total: 1, page: 1, pageSize: 20, totalPages: 1, eventOptions: ['data_exported', 'login_success'] })
  }
  return Promise.resolve(new Response(JSON.stringify({ ok: false, error: 'not found ' + url }), { status: 404, headers: { 'content-type': 'application/json' } }))
}

async function mountView(path = '/admin/audit') {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/admin/audit', name: 'adminAudit', component: DataAuditView }],
  })
  await router.push(path)
  await router.isReady()
  const wrapper = mount(DataAuditView, { global: { plugins: [router] } })
  await flushPromises()
  return { wrapper, router }
}

beforeEach(() => {
  calls.length = 0
  session.loaded = true
  session.authRequired = true
  session.user = { id: 'u_admin', accountId: 1, displayName: '管理员', role: 'super_admin' }
  vi.stubGlobal('fetch', vi.fn(fetchMock))
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('DataAuditView', () => {
  it('账号列表、详情、分栏筛选和条目详情', async () => {
    const { wrapper, router } = await mountView()
    expect(wrapper.text()).toContain('甲老师')
    expect(wrapper.text()).toContain('账号总数')
    expect(wrapper.get('[data-testid="audit-tab-accounts"]').attributes('data-active')).toBe('true')

    await wrapper.get('[data-testid="audit-account-row"]').trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('账号数据 · 甲老师（ID 2）')
    expect(wrapper.text()).toContain('一中')
    expect(wrapper.text()).toContain('最近操作')
    expect(wrapper.text()).toContain('使用密码登录成功')

    await wrapper.get('[data-testid="audit-section-cards"]').trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('解方程 x+1=2')
    expect(calls.some(url => url.includes('/audit/account?') && url.includes('section=cards'))).toBe(true)

    const selects = wrapper.findAll('select')
    const cardType = selects.find(select => select.findAll('option').some(option => option.text() === '同类型题'))
    expect(cardType).toBeTruthy()
    calls.length = 0
    await cardType!.setValue('similar')
    await flushPromises()
    expect(calls.some(url => url.includes('section=cards') && url.includes('cardType=similar') && url.includes('page=1'))).toBe(true)

    await wrapper.get('[data-testid="audit-row"] button').trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('题库详情')
    expect(wrapper.text()).toContain('我的答案')
    expect(wrapper.text()).toContain('x=2')
    expect(wrapper.text()).not.toContain('ownerId')
    expect(calls.some(url => url.includes('/audit/account-item?') && url.includes('itemId=c1'))).toBe(true)

    await wrapper.findAll('button').find(button => button.text().includes('返回题库列表'))!.trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('解方程 x+1=2')

    // AI 设置：显示配置但脱敏 apiKey
    await wrapper.get('[data-testid="audit-section-ai"]').trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('默认配置')
    expect(wrapper.text()).toContain('gpt-x')
    expect(wrapper.text()).toContain('已配置（出于安全不显示内容）')
    expect(wrapper.text()).not.toContain('secret')

    // 账号操作日志分栏
    await wrapper.get('[data-testid="audit-section-logs"]').trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('使用密码登录成功')
    expect(wrapper.text()).toContain('本账号发起')
    expect(calls.some(url => url.includes('/audit/account?') && url.includes('section=logs') && url.includes('ownerId=u_a'))).toBe(true)

    await wrapper.findAll('button').find(button => button.text() === '返回账号列表')!.trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('账号列表')

    await wrapper.get('[data-testid="audit-tab-archives"]').trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.query.tab).toBe('archives')
    expect(router.currentRoute.value.path).toBe('/admin/audit')
  })

  it('归档列表、归档详情与归档条目', async () => {
    const { wrapper } = await mountView('/admin/audit?tab=archives')
    expect(wrapper.text()).toContain('乙老师')
    expect(wrapper.text()).toContain('学生 2 · 错题 3 · 组卷 1 · 文档 1')

    const keyword = wrapper.findAll('input').find(input => input.attributes('placeholder') === '姓名 / 原邮箱 / 归档 ID')
    await keyword!.setValue('不存在')
    expect(wrapper.text()).toContain('没有符合条件的归档')
    await keyword!.setValue('乙老师')
    expect(wrapper.text()).toContain('乙老师')

    await wrapper.get('[data-testid="audit-archive-row"]').trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('数据归档 · 乙老师（原 ID 9）')
    expect(wrapper.text()).toContain('归档操作人')
    expect(wrapper.text()).toContain('管理员')
    expect(wrapper.find('[data-testid="audit-section-ai"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="audit-section-importedFiles"]').exists()).toBe(false)

    await wrapper.get('[data-testid="audit-section-students"]').trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('旧学生')
    await wrapper.get('[data-testid="audit-row"] button').trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('学生详情')
    expect(wrapper.text()).toContain('旧学生')
    expect(wrapper.text()).not.toContain('ownerId')
    expect(calls.some(url => url.includes('/audit/archive-item?') && url.includes('archiveId=audit_1') && url.includes('itemId=rec1'))).toBe(true)
  })

  it('操作记录页签与筛选参数', async () => {
    const { wrapper } = await mountView('/admin/audit?tab=events')
    expect(wrapper.text()).toContain('导出数据包（export_x）')
    expect(wrapper.text()).toContain('数据操作')

    calls.length = 0
    const eventSelect = wrapper.findAll('select').find(select => select.findAll('option').some(option => (option.element as HTMLOptionElement).value === 'data_exported'))
    await eventSelect!.setValue('data_exported')
    await flushPromises()
    expect(calls.some(url => url.includes('/audit/logs?') && url.includes('event=data_exported') && url.includes('page=1'))).toBe(true)

    const details = wrapper.find('details')
    expect(details.exists()).toBe(true)
    expect(details.text()).toContain('查看详情')
    expect(details.text()).toContain('export_x')
    expect(details.text()).not.toContain('secret')

    const accountInput = wrapper.findAll('input').find(input => input.attributes('placeholder') === '输入账号 ID')
    await accountInput!.setValue('2')
    const directionSelect = wrapper.findAll('select').find(select => select.findAll('option').some(option => (option.element as HTMLOptionElement).value === 'actor'))
    await directionSelect!.setValue('actor')
    await flushPromises()
    expect(calls.some(url => url.includes('accountId=2') && url.includes('direction=actor'))).toBe(true)
  })

  it('非超管与 403 显示权限提示', async () => {
    session.user = { role: 'user' }
    const first = await mountView()
    expect(first.wrapper.text()).toContain('需要超级管理员权限')
    expect(calls.length).toBe(0)
    first.wrapper.unmount()

    session.user = { role: 'super_admin' }
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response(JSON.stringify({ ok: false, error: '需要超级管理员权限' }), { status: 403, headers: { 'content-type': 'application/json' } }))))
    const second = await mountView()
    expect(second.wrapper.text()).toContain('需要超级管理员权限')
  })
})
