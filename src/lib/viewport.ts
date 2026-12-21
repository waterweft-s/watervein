import { ref, type Ref } from 'vue'

const MOBILE_QUERY = '(max-width: 820px)'

const mobile = ref(typeof window !== 'undefined' ? window.matchMedia(MOBILE_QUERY).matches : false)

if (typeof window !== 'undefined') {
  const mq = window.matchMedia(MOBILE_QUERY)
  mq.addEventListener('change', (e) => {
    mobile.value = e.matches
  })
}

/** 响应式：当前是否处于移动端窄屏布局 */
export const isMobile: Ref<boolean> = mobile
