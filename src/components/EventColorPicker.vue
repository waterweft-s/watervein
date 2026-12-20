<script setup lang="ts">
import { EVENT_PALETTE } from '../lib/utils'

defineProps<{ modelValue: string }>()
const emit = defineEmits<{ (e: 'update:modelValue', value: string): void }>()

function onCustom(e: Event): void {
  emit('update:modelValue', (e.target as HTMLInputElement).value)
}
</script>

<template>
  <div class="color-editor">
    <button
      v-for="c in EVENT_PALETTE"
      :key="c"
      type="button"
      class="color-swatch"
      :class="{ active: c === modelValue }"
      :style="{ background: c }"
      :title="c"
      @click="emit('update:modelValue', c)"
    />
    <label class="color-custom" title="自定义颜色">
      <input type="color" :value="modelValue" @change="onCustom" />
    </label>
  </div>
</template>
