import { createRouter, createWebHashHistory } from 'vue-router'
import OverviewView from './views/OverviewView.vue'
import StudentsView from './views/StudentsView.vue'
import BankView from './views/BankView.vue'
import TasksView from './views/TasksView.vue'

const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', redirect: '/overview' },
    { path: '/overview', name: 'overview', component: OverviewView, meta: { title: '总览' } },
    { path: '/students', name: 'students', component: StudentsView, meta: { title: '学生' } },
    { path: '/bank', name: 'bank', component: BankView, meta: { title: '题库' } },
    { path: '/tasks', name: 'tasks', component: TasksView, meta: { title: '后台任务' } },
    { path: '/:pathMatch(.*)*', redirect: '/overview' },
  ],
})

export default router
