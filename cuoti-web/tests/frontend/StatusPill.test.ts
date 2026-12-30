import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import StatusPill from '../../web/src/components/StatusPill.vue'

describe('StatusPill 任务状态徽标', () => {
  it('运行中显示「生成中」并使用 pending 色调', () => {
    const wrapper = mount(StatusPill, { props: { status: 'running' } })
    expect(wrapper.text()).toBe('生成中')
    expect(wrapper.get('[data-testid="job-status"]').attributes('data-tone')).toBe('pending')
  })

  it('成功显示「已完成」并使用 done 色调', () => {
    const wrapper = mount(StatusPill, { props: { status: 'succeeded' } })
    expect(wrapper.text()).toBe('已完成')
    expect(wrapper.get('[data-testid="job-status"]').attributes('data-tone')).toBe('done')
  })

  it('失败显示「失败」并使用 error 色调', () => {
    const wrapper = mount(StatusPill, { props: { status: 'failed' } })
    expect(wrapper.text()).toBe('失败')
    expect(wrapper.get('[data-testid="job-status"]').attributes('data-tone')).toBe('error')
  })
})
