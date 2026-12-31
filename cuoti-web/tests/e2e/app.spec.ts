import { expect, test } from '@playwright/test'

test.describe.configure({ mode: 'serial' })

test.beforeAll(async ({ request }) => {
  const student = await request.post('/api/students', { data: { name: '端到端学生', grade: '七上', group: '一班' } })
  expect(student.ok()).toBeTruthy()
  expect((await student.json()).ok).toBe(true)

  const card = await request.post('/api/cards', {
    data: {
      student: '端到端学生',
      grade: '七上',
      question: '计算 1+1',
      topic: '代数',
      point: '有理数',
      cause: '粗心',
      difficulty: '易',
      tags: '计算',
      correctAnswer: '2',
      myAnswer: '3',
      analysis: '测试解析',
    },
  })
  expect(card.ok()).toBeTruthy()
  expect((await card.json()).ok).toBe(true)
})

test('首页重定向到新版 Vue 界面（旧版页面已移除）', async ({ page }) => {
  const pageErrors: string[] = []
  page.on('pageerror', error => pageErrors.push(error.message))

  await page.goto('/')
  await expect(page).toHaveURL(/\/app\/#\/overview/)
  await expect(page.locator('#view-title')).toHaveText('总览')
  await expect(page.getByTestId('overview-view')).toContainText('错题总数')
  await expect(page.getByTestId('overview-view')).toContainText('端到端学生')
  expect(pageErrors).toEqual([])
})

test('Vue 3 新版界面：总览、学生、题库与筛选', async ({ page }) => {
  const pageErrors: string[] = []
  page.on('pageerror', error => pageErrors.push(error.message))

  await page.goto('/app/')
  await expect(page.locator('#view-title')).toHaveText('总览')
  const overview = page.getByTestId('overview-view')
  await expect(overview.locator('.cuoti-stat-value').first()).toHaveText('1')
  await expect(overview).toContainText('最近 8 周新增错题')

  await page.getByRole('link', { name: '学生', exact: true }).click()
  const students = page.getByTestId('students-view')
  await expect(students).toBeVisible()
  await expect(students).toContainText('端到端学生')
  await students.getByRole('button', { name: /端到端学生/ }).click()
  await expect(page.getByTestId('student-detail')).toContainText('粗心')
  await expect(page.getByTestId('student-detail')).toContainText('代数')

  await page.getByRole('link', { name: '题库', exact: true }).click()
  const bank = page.getByTestId('bank-view')
  await expect(bank.locator('tbody tr')).toHaveCount(1)
  await expect(bank).toContainText('代数')

  await bank.getByPlaceholder(/检索学生/).fill('不存在的关键词')
  await expect(bank).toContainText('没有符合筛选条件的题目')
  await bank.getByPlaceholder(/检索学生/).fill('粗心')
  await expect(bank.locator('tbody tr')).toHaveCount(1)
  await bank.getByLabel('类型').selectOption('similar')
  await expect(bank).toContainText('没有符合筛选条件的题目')
  await bank.getByRole('button', { name: '重置筛选' }).click()
  await expect(bank.locator('tbody tr')).toHaveCount(1)

  // 切换主题应作用于 html 根节点
  await page.getByRole('button', { name: /切换到深色/ }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await page.getByRole('button', { name: /切换到浅色/ }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')

  expect(pageErrors).toEqual([])
})

test('导入导出：导出内容自己勾选，不再有后台任务', async ({ page }) => {
  const pageErrors: string[] = []
  page.on('pageerror', error => pageErrors.push(error.message))

  await page.goto('/app/#/export')
  const view = page.getByTestId('export-view')
  await expect(view).toBeVisible()
  await expect(page.locator('.cuoti-export-mode-tabs .cuoti-export-tab')).toHaveText(['导出', '导入', '历史记录'])
  await expect(page.getByTestId('export-tab-tasks')).toHaveCount(0)
  await expect(page.getByTestId('tasks-view')).toHaveCount(0)
  await expect(page.locator('.cuoti-side-nav')).not.toContainText('后台任务')
  // 导出页先让用户勾选要导出的内容
  await expect(page.getByTestId('export-scope-card')).toContainText('要导出什么')
  await expect(page.getByTestId('export-scope-students')).toBeVisible()
  await expect(page.getByTestId('export-scope-profiles')).toBeVisible()
  await expect(page.getByTestId('export-submit')).toBeDisabled()
  await expect(page.getByTestId('students-panel')).toHaveCount(0)
  await page.getByTestId('export-scope-students').locator('input[type="checkbox"]').check()
  await expect(page.getByTestId('students-panel')).toBeVisible()
  await expect(page.getByTestId('export-picker-students')).toHaveAttribute('data-active', 'true')
  await expect(view).toContainText('可选学生')
  // 学生关联资料与导出字段收进出口底部的「导出设置」弹窗
  await expect(page.getByTestId('export-options-modal')).toHaveCount(0)
  await page.getByTestId('export-options-open').click()
  await expect(page.getByTestId('export-options-modal')).toBeVisible()
  await expect(page.getByTestId('export-options-modal')).toContainText('学生关联资料')
  await expect(page.getByTestId('export-options-modal')).toContainText('导出字段')
  await expect(page.getByTestId('export-options-modal')).not.toContainText('隐私处理')

  // 旧地址 /tasks 回到导入导出
  await page.goto('/app/#/tasks')
  await expect(page).toHaveURL(/\/app\/#\/export/)
  await expect(page.getByTestId('export-view')).toBeVisible()

  expect(pageErrors).toEqual([])
})

test('Vue AI 设置：模型配置、默认项只读、自定义标准与大纲、预览与删除确认', async ({ page, request }) => {
  const pageErrors: string[] = []
  page.on('pageerror', error => pageErrors.push(error.message))

  await page.goto('/app/#/settings?tab=ai')
  const view = page.getByTestId('ai-settings-view')
  await expect(view).toBeVisible()
  await expect(page.getByTestId('ai-status')).toHaveText('模型未启用')
  await expect(page.getByTestId('ai-scenario-intake')).toHaveAttribute('data-active', 'true')

  // 1) 新增、保存模型配置（保存后自动设为当前）
  await page.getByTestId('ai-config-add').click()
  await page.getByTestId('ai-config-name').fill('E2E 测试配置')
  await page.getByTestId('ai-config-model').fill('e2e-model')
  await page.getByTestId('ai-config-base').fill('https://example.invalid/v1')
  await page.getByTestId('ai-config-key').fill('sk-e2e-secret-value')
  await page.getByTestId('ai-config-save').click()
  await expect(page.getByTestId('ai-config-message')).toContainText('模型配置已保存')
  await expect(page.getByTestId('ai-config-card')).toHaveCount(1)
  await expect(page.getByTestId('ai-config-card')).toContainText('E2E 测试配置')
  await expect(page.getByTestId('ai-config-card')).toContainText('e2e-model')
  await expect(page.getByTestId('ai-status')).toHaveText('模型已启用')
  await expect(page.locator('body')).not.toContainText('sk-e2e-secret-value')

  // 密钥不回传：接口只给 hasKey，响应里不能包含明文
  const saved = await request.get('/api/settings/ai')
  expect(saved.ok()).toBeTruthy()
  const savedText = JSON.stringify(await saved.json())
  expect(savedText).toContain('"hasKey":true')
  expect(savedText).not.toContain('sk-e2e-secret-value')

  // 2) 默认标准只读；新增自定义标准后可编辑并设为场景默认
  const defaultCard = page.getByTestId('ai-standard-card').filter({ hasText: '本场景默认' }).first()
  await expect(defaultCard.getByRole('button', { name: '编辑' })).toHaveCount(0)
  await defaultCard.click()
  await expect(page.getByTestId('ai-standard-viewer')).toContainText('默认标准只读')

  await page.getByTestId('ai-new-standard').click()
  await expect(page.getByTestId('ai-new-standard-name')).toHaveValue(/副本/)
  await page.getByTestId('ai-new-standard-name').fill('E2E 自定义标准')
  await page.getByTestId('ai-new-standard-value').fill('这是端到端测试创建的自定义分析标准。')
  await page.getByTestId('ai-new-standard-save').click()
  await expect(page.getByTestId('ai-prompt-message')).toContainText('分析标准已添加')
  await expect(page.getByTestId('ai-standard-editor')).toBeVisible()
  await expect(page.getByTestId('ai-standard-name')).toHaveValue('E2E 自定义标准')
  await page.getByTestId('ai-standard-value').fill('修改后的自定义标准内容。')
  await page.getByTestId('ai-standard-save').click()
  await expect(page.getByTestId('ai-prompt-message')).toContainText('分析标准已保存')

  await page.getByTestId('ai-default-pick').selectOption({ label: 'E2E 自定义标准' })
  await page.getByTestId('ai-default-apply').click()
  await expect(page.getByTestId('ai-prompt-message')).toContainText('本场景默认分析标准已更新')
  await expect(page.getByTestId('ai-standard-card').filter({ hasText: 'E2E 自定义标准' })).toContainText('本场景默认')

  // 3) 新增大纲预填默认内容；保存后可预览合并结果
  await page.getByTestId('ai-new-outline').click()
  await expect(page.getByTestId('ai-outline-name')).toHaveValue(/副本/)
  await expect(page.getByTestId('ai-outline-prompt')).not.toHaveValue('')
  await page.getByTestId('ai-outline-name').fill('E2E 自定义大纲')
  await page.getByTestId('ai-outline-prompt').fill('请按 E2E 自定义大纲分析题目 {{standard}}')
  await page.getByTestId('ai-outline-save').click()
  await expect(page.getByTestId('ai-prompt-message')).toContainText('提示词大纲已新增')
  await expect(page.getByTestId('ai-outline-card').filter({ hasText: 'E2E 自定义大纲' })).toBeVisible()

  await expect(page.getByTestId('ai-final-preview')).toHaveCount(0)
  await page.getByTestId('ai-preview-toggle').click()
  await expect(page.getByTestId('ai-final-preview')).toContainText('请按 E2E 自定义大纲分析题目 修改后的自定义标准内容。')

  // 4) 删除需要页面内确认，确认后生效
  await page.getByTestId('ai-outline-card').filter({ hasText: 'E2E 自定义大纲' }).getByRole('button', { name: '删除' }).click()
  await expect(page.getByTestId('ai-delete-confirm')).toBeVisible()
  await page.getByTestId('ai-delete-confirm').click()
  await expect(page.getByTestId('ai-prompt-message')).toContainText('提示词大纲已删除')
  await expect(page.getByTestId('ai-outline-card').filter({ hasText: 'E2E 自定义大纲' })).toHaveCount(0)

  await page.getByTestId('ai-standard-card').filter({ hasText: 'E2E 自定义标准' }).getByRole('button', { name: '删除' }).click()
  await page.getByTestId('ai-delete-confirm').click()
  await expect(page.getByTestId('ai-prompt-message')).toContainText('分析标准已删除')
  await expect(page.getByTestId('ai-standard-card').filter({ hasText: 'E2E 自定义标准' })).toHaveCount(0)

  await page.getByTestId('ai-config-card').getByRole('button', { name: '删除' }).click()
  await page.getByTestId('ai-delete-confirm').click()
  await expect(page.getByTestId('ai-config-message')).toContainText('模型配置已删除')
  await expect(page.getByTestId('ai-config-card')).toHaveCount(0)
  await expect(page.getByTestId('ai-status')).toHaveText('模型未启用')

  expect(pageErrors).toEqual([])
})
