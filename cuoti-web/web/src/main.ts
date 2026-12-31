import { createApp } from 'vue'
import App from './App.vue'
import router from './router'
import './styles/cuoti.css'
import './styles/app.css'
import './styles/auth.css'
import './styles/prefs.css'

createApp(App).use(router).mount('#app')
