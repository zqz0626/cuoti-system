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

test('旧版首页仍正常启动（模块化后），并可跳转到新版界面', async ({ page }) => {
  const pageErrors: string[] = []
  page.on('pageerror', error => pageErrors.push(error.message))

  await page.goto('/')
  await expect(page.locator('#view-title')).toHaveText('总览')
  await expect(page.locator('#content')).toContainText('错题总数')
  await expect(page.locator('#content')).toContainText('端到端学生')

  await page.getByRole('link', { name: '新版界面' }).click()
  await expect(page).toHaveURL(/\/app\//)
  await expect(page.locator('#view-title')).toHaveText('总览')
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

test('后台任务：提交数据导出、等待完成、下载任务结果', async ({ page, request }) => {
  const pdf = await request.post('/api/jobs', {
    data: { type: 'pdf', payload: { html: '<!doctype html><html><body><h1>E2E PDF</h1></body></html>', filename: 'e2e-task.pdf' } },
  })
  expect(pdf.status()).toBe(202)

  const pageErrors: string[] = []
  page.on('pageerror', error => pageErrors.push(error.message))

  await page.goto('/app/#/tasks')
  const tasks = page.getByTestId('tasks-view')
  await expect(tasks).toContainText('端到端学生')
  await expect(tasks.locator('tbody tr')).toHaveCount(1, { timeout: 30000 })

  await tasks.getByRole('checkbox', { name: /端到端学生/ }).check()
  await tasks.getByRole('button', { name: /后台导出所选学生/ }).click()
  await expect(tasks.getByTestId('task-message')).toContainText('已提交后台导出任务')
  await expect(tasks.locator('tbody tr')).toHaveCount(2, { timeout: 30000 })

  // 轮询直到两个任务全部完成（PDF 需要调用本机 Edge/Chrome）
  await expect(tasks.getByTestId('job-status').filter({ hasText: /排队中|生成中/ })).toHaveCount(0, { timeout: 90000 })
  await expect(tasks.getByTestId('job-status').filter({ hasText: '已完成' })).toHaveCount(2)
  await expect(tasks.getByRole('link', { name: '下载' })).toHaveCount(2)
  await expect(tasks).toContainText('e2e-task.pdf')
  await expect(tasks).toContainText(/\.zip/)

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    tasks.getByRole('link', { name: '下载' }).first().click(),
  ])
  expect(download.suggestedFilename()).toMatch(/\.(pdf|zip)$/)

  expect(pageErrors).toEqual([])
})
