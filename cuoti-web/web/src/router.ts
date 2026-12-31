import { createRouter, createWebHashHistory } from 'vue-router'
import OverviewView from './views/OverviewView.vue'
import StudentsView from './views/StudentsView.vue'
import BankView from './views/BankView.vue'
import IntakeView from './views/IntakeView.vue'
import SimilarFinderView from './views/SimilarFinderView.vue'
import ComposeView from './views/ComposeView.vue'
import ComposeHistoryView from './views/ComposeHistoryView.vue'
import ReportView from './views/ReportView.vue'
import ReportHistoryView from './views/ReportHistoryView.vue'
import DataExportView from './views/DataExportView.vue'
import AccountView from './views/AccountView.vue'
import AdminOverviewView from './views/AdminOverviewView.vue'
import AdminAccountsView from './views/AdminAccountsView.vue'
import DataAuditView from './views/DataAuditView.vue'
import SettingsView from './views/SettingsView.vue'
import HelpView from './views/HelpView.vue'
import LoginView from './views/auth/LoginView.vue'
import RegisterView from './views/auth/RegisterView.vue'
import ResetPasswordView from './views/auth/ResetPasswordView.vue'
import { loadSession } from './lib/session'

const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', redirect: '/overview' },
    { path: '/login', name: 'login', component: LoginView, meta: { title: '登录', layout: 'auth', public: true } },
    { path: '/register', name: 'register', component: RegisterView, meta: { title: '注册账户', layout: 'auth', public: true } },
    { path: '/reset-password', name: 'resetPassword', component: ResetPasswordView, meta: { title: '找回密码', layout: 'auth', public: true } },
    { path: '/overview', name: 'overview', component: OverviewView, meta: { title: '总览' } },
    { path: '/students', name: 'students', component: StudentsView, meta: { title: '学生' } },
    { path: '/bank', name: 'bank', component: BankView, meta: { title: '题库' } },
    { path: '/intake', name: 'intake', component: IntakeView, meta: { title: '录入' } },
    { path: '/similar-find', name: 'similarFind', component: SimilarFinderView, meta: { title: 'AI 找同类型题' } },
    { path: '/compose', name: 'compose', component: ComposeView, meta: { title: '开始组卷' } },
    { path: '/compose/history', name: 'composeHistory', component: ComposeHistoryView, meta: { title: '组卷历史' } },
    { path: '/report', name: 'report', component: ReportView, meta: { title: '生成报告' } },
    { path: '/report/history', name: 'reportHistory', component: ReportHistoryView, meta: { title: '报告历史' } },
    { path: '/export', name: 'export', component: DataExportView, meta: { title: '导入导出' } },
    { path: '/account', name: 'account', component: AccountView, meta: { title: '个人资料' } },
    { path: '/admin', name: 'adminOverview', component: AdminOverviewView, meta: { title: '管理概览' } },
    { path: '/admin/accounts', name: 'adminAccounts', component: AdminAccountsView, meta: { title: '账号管理' } },
    { path: '/admin/audit', name: 'adminAudit', component: DataAuditView, meta: { title: '数据审计' } },
    // 旧「后台任务」页面已移除，旧地址回到导入导出。
    { path: '/tasks', redirect: '/export' },
    { path: '/settings', name: 'settings', component: SettingsView, meta: { title: '设置' } },
    { path: '/help', name: 'help', component: HelpView, meta: { title: '帮助' } },
    { path: '/:pathMatch(.*)*', redirect: '/overview' },
  ],
})

router.beforeEach(async (to) => {
  const state = await loadSession()
  if (to.meta.public === true) {
    if (to.path === '/login') {
      if (!state.authRequired || state.user) return '/overview'
    } else if (to.path === '/register') {
      if (state.authRequired && state.user) return '/overview'
    } else if (to.path === '/reset-password') {
      if (!state.authRequired || state.user) return '/overview'
    }
    return true
  }
  if (state.authRequired && !state.user) {
    return { path: '/login', query: to.fullPath && to.fullPath !== '/' ? { redirect: to.fullPath } : undefined }
  }
  // 超级管理员只管理账号：没有自己的学生、题库、录入、组卷、报告、导入导出等业务页面，
  // 访问业务地址（包括旧的 /tasks、/export 以及普通总览）都回到管理概览。
  if (state.user?.role === 'super_admin') {
    const adminArea = to.path === '/admin' || to.path.startsWith('/admin/')
    const accountPages = to.path === '/account' || to.path === '/settings' || to.path === '/help'
    if (!adminArea && !accountPages) return '/admin'
  }
  return true
})

export default router
