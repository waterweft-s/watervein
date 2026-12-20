import { createApp } from 'vue'
import { createPinia } from 'pinia'
import App from './App.vue'
import './style.css'
import { useNovelStore } from './store'

const app = createApp(App)
const pinia = createPinia()
app.use(pinia)

const store = useNovelStore(pinia)
store.boot()
store.$subscribe(
  () => {
    store.schedulePersist()
  },
  { detached: true, deep: true },
)

app.mount('#app')
