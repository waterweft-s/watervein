<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'

export interface MenuItem {
  label: string
  danger?: boolean
  separatorBefore?: boolean
  onClick: () => void
}

const props = defineProps<{ x: number; y: number; items: MenuItem[] }>()
const emit = defineEmits<{ (e: 'close'): void }>()

const rootEl = ref<HTMLElement | null>(null)

const style = computed(() => {
  const width = 176
  const height = props.items.length * 36 + 14
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1200
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800
  return {
    left: `${Math.max(6, Math.min(props.x, vw - width - 8))}px`,
    top: `${Math.max(6, Math.min(props.y, vh - height - 8))}px`,
  }
})

function close(): void {
  emit('close')
}

function onDocDown(e: PointerEvent | MouseEvent): void {
  if (rootEl.value && e.target instanceof Node && rootEl.value.contains(e.target)) return
  close()
}

function onKey(e: KeyboardEvent): void {
  if (e.key === 'Escape') close()
}

function choose(item: MenuItem): void {
  item.onClick()
  close()
}

onMounted(() => {
  window.addEventListener('pointerdown', onDocDown, true)
  window.addEventListener('contextmenu', onDocDown, true)
  window.addEventListener('keydown', onKey)
})
onUnmounted(() => {
  window.removeEventListener('pointerdown', onDocDown, true)
  window.removeEventListener('contextmenu', onDocDown, true)
  window.removeEventListener('keydown', onKey)
})
</script>

<template>
  <Teleport to="body">
    <div ref="rootEl" class="context-menu" :style="style" @pointerdown.stop @contextmenu.prevent>
      <button
        v-for="(item, index) in items"
        :key="index"
        type="button"
        class="context-item"
        :class="{ danger: item.danger, separated: item.separatorBefore }"
        @click="choose(item)"
      >
        {{ item.label }}
      </button>
    </div>
  </Teleport>
</template>
