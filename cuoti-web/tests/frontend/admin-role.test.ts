import { beforeEach, describe, expect, it } from 'vitest'
import router from '../../web/src/router'
import { session } from '../../web/src/lib/session'

describe('超级管理员角色边界', () => {
  beforeEach(() => {
    session.loaded = true
    session.authRequired = true
    session.notification = null
    session.user = { id: 'u_admin', accountId: 1, displayName: '超管', role: 'super_admin' }
  })

  it('超级管理员只进入管理页面：业务页面、导入导出和旧任务地址都回到管理概览', async () => {
    await router.push('/admin')
    await router.isReady()
    expect(router.currentRoute.value.path).toBe('/admin')

    for (const path of ['/overview', '/students', '/bank', '/intake', '/intake?kind=similar', '/similar-find', '/compose', '/compose/history', '/report', '/report/history', '/export', '/export?tab=import', '/tasks']) {
      await router.push(path)
      await router.isReady()
      expect(router.currentRoute.value.path, path).toBe('/admin')
    }

    for (const path of ['/admin/accounts', '/admin/audit', '/account', '/settings', '/help']) {
      await router.push(path)
      await router.isReady()
      expect(router.currentRoute.value.path, path).toBe(path)
    }
  })
})
