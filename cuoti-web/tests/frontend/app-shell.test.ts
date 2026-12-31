import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import { nextTick } from 'vue'
import App from '../../web/src/App.vue'
import { session } from '../../web/src/lib/session'
import { acceptConfirm, askConfirm, confirmState } from '../../web/src/lib/confirm'

const Dummy = { template: '<div />' }

async function makeRouter(initial = '/overview') {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/overview', component: Dummy, meta: { title: '总览' } },
      { path: '/students', component: Dummy, meta: { title: '学生' } },
      { path: '/bank', component: Dummy, meta: { title: '题库' } },
      { path: '/intake', component: Dummy, meta: { title: '录入' } },
      { path: '/compose', component: Dummy, meta: { title: '开始组卷' } },
      { path: '/compose/history', component: Dummy, meta: { title: '组卷历史' } },
      { path: '/report', component: Dummy, meta: { title: '生成报告' } },
      { path: '/report/history', component: Dummy, meta: { title: '报告历史' } },
      { path: '/account', component: Dummy, meta: { title: '个人资料' } },
      { path: '/settings', component: Dummy, meta: { title: 'AI 设置' } },
      { path: '/tasks', component: Dummy, meta: { title: '后台任务' } },
      { path: '/help', component: Dummy, meta: { title: '帮助' } },
    ],
  })
  await router.push(initial)
  await router.isReady()
  return router
}

describe('App 外壳细节（与旧版一致）', () => {
  beforeEach(() => {
    session.loaded = true
    session.authRequired = false
    session.user = null
    document.body.innerHTML = ''
  })
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('二级导航默认收起、各组独立折叠/展开、当前分组随路由自动展开，录入标题随类型变化', async () => {
    const router = await makeRouter('/overview')
    const wrapper = mount(App, { global: { plugins: [router] }, attachTo: document.body })
    await flushPromises()
    const group = (key: string) => wrapper.find(`.cuoti-nav-group[data-nav-group="${key}"]`)
    const subnav = (key: string) => group(key).find('.cuoti-side-subnav').element as HTMLElement
    const parent = (key: string) => group(key).find('.cuoti-side-parent')

    // 默认全部收起
    for (const key of ['intake', 'compose', 'report']) {
      expect(group(key).exists()).toBe(true)
      expect(subnav(key).style.display).toBe('none')
      expect(parent(key).attributes('aria-expanded')).toBe('false')
    }

    // 点开录入：只展开这一组
    await parent('intake').trigger('click')
    expect(subnav('intake').style.display).not.toBe('none')
    expect(parent('intake').attributes('aria-expanded')).toBe('true')
    expect(subnav('compose').style.display).toBe('none')
    expect(subnav('report').style.display).toBe('none')

    // 点开组卷：各组独立，录入仍保持展开（点开其他分组不会收起已展开的分组）
    await parent('compose').trigger('click')
    expect(subnav('intake').style.display).not.toBe('none')
    expect(subnav('compose').style.display).not.toBe('none')

    // 再点已展开的组卷：只收起组卷，录入保持展开
    await parent('compose').trigger('click')
    expect(subnav('intake').style.display).not.toBe('none')
    expect(subnav('compose').style.display).toBe('none')

    // 跳转到录入同类型题：录入保持展开，标题为「同类型题录入」
    await router.push('/intake?kind=similar')
    await flushPromises()
    expect(subnav('intake').style.display).not.toBe('none')
    expect(wrapper.find('#view-title').text()).toBe('同类型题录入')
    expect(group('intake').attributes('data-active')).toBe('true')
    expect(wrapper.find('.cuoti-nav-group[data-nav-group="intake"] .cuoti-side-sublink[data-active="true"]').text()).toBe('同类型题')

    await router.push('/intake?kind=wrong')
    await flushPromises()
    expect(wrapper.find('#view-title').text()).toBe('错题录入')

    // 跳转到顶层页面：已展开的分组保持原样（不会自动收起）
    await router.push('/students')
    await flushPromises()
    expect(subnav('intake').style.display).not.toBe('none')
    expect(subnav('compose').style.display).toBe('none')
    expect(wrapper.find('#view-title').text()).toBe('学生')

    // 跳到组卷历史：自动展开组卷分组（录入仍保持展开），标题正确
    await router.push('/compose/history')
    await flushPromises()
    expect(subnav('compose').style.display).not.toBe('none')
    expect(subnav('intake').style.display).not.toBe('none')
    expect(wrapper.find('#view-title').text()).toBe('组卷历史')

    wrapper.unmount()
  })

  it('危险操作使用统一页内确认弹窗（取消/确认/Esc），不依赖浏览器原生 confirm', async () => {
    const router = await makeRouter('/overview')
    const wrapper = mount(App, { global: { plugins: [router] }, attachTo: document.body })
    await flushPromises()
    const result = askConfirm({ message: '确定删除这份内容吗？', danger: true, confirmLabel: '删除内容' })
    await nextTick()
    await flushPromises()
    expect(confirmState.open).toBe(true)
    const modal = document.querySelector('.cuoti-confirm-modal') as HTMLElement
    expect(modal).not.toBeNull()
    expect(modal.textContent).toContain('确定删除这份内容吗？')
    expect(modal.querySelector('#cuoti-confirm-title')?.textContent).toBe('请确认操作')
    expect(modal.querySelector('.cuoti-ai-danger-solid')?.textContent).toBe('删除内容')
    // 危险确认默认聚焦取消按钮
    expect(document.activeElement?.textContent).toBe('取消')

    // 取消 → resolve(false)
    ;(modal.querySelector('.cuoti-confirm-actions .cuoti-btn') as HTMLButtonElement).click()
    await flushPromises()
    await expect(result).resolves.toBe(false)
    expect(confirmState.open).toBe(false)

    // Esc 取消
    const escResult = askConfirm({ message: '按 Esc 取消', danger: true })
    await nextTick()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await flushPromises()
    await expect(escResult).resolves.toBe(false)

    // 确认 → resolve(true)
    const okResult = askConfirm({ message: '确认执行', confirmLabel: '执行' })
    await nextTick()
    ;(document.querySelector('.cuoti-confirm-actions .cuoti-primary') as HTMLButtonElement).click()
    await flushPromises()
    await expect(okResult).resolves.toBe(true)

    // action 模式：执行失败时留在弹窗内显示错误，可再次确认
    let attempts = 0
    const actionResult = askConfirm({
      message: '执行动作',
      action: async () => {
        attempts += 1
        if (attempts === 1) throw new Error('模拟失败')
      },
    })
    await nextTick()
    ;(document.querySelector('.cuoti-confirm-actions .cuoti-primary') as HTMLButtonElement).click()
    await flushPromises()
    expect(confirmState.open).toBe(true)
    expect(confirmState.error).toContain('模拟失败')
    await acceptConfirm()
    await flushPromises()
    await expect(actionResult).resolves.toBe(true)
    expect(confirmState.open).toBe(false)
    wrapper.unmount()
  })
})
