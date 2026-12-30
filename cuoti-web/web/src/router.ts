import { createRouter, createWebHashHistory } from 'vue-router'
import OverviewView from './views/OverviewView.vue'
import StudentsView from './views/StudentsView.vue'
import BankView from './views/BankView.vue'
import TasksView from './views/TasksView.vue'
import AiSettingsView from './views/AiSettingsView.vue'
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
    { path: '/help', name: 'help', component: HelpView, meta: { title: '帮助' } },
    { path: '/tasks', name: 'tasks', component: TasksView, meta: { title: '后台任务' } },
    { path: '/settings', name: 'settings', component: AiSettingsView, meta: { title: 'AI 设置' } },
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
  return true
})

export default router
