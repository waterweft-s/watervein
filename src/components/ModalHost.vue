<script setup lang="ts">
import { computed, nextTick, reactive, ref, watch } from 'vue'
import { modalState, resolveModal } from '../lib/modal'

const cfg = computed(() => modalState.config)
const values = reactive<Record<string, string>>({})
const error = ref('')
const formEl = ref<HTMLFormElement | null>(null)

watch(cfg, (config) => {
  error.value = ''
  for (const key of Object.keys(values)) delete values[key]
  if (config) {
    for (const field of config.fields) values[field.key] = field.value ?? ''
    nextTick(() => {
      const el = formEl.value?.querySelector('input, textarea') as HTMLElement | null
      el?.focus()
    })
  }
})

function cancel(): void {
  if (!cfg.value) return
  resolveModal(cfg.value.fields.length ? null : false)
}

function submit(): void {
  const config = cfg.value
  if (!config) return
  if (!config.fields.length) {
    resolveModal(true)
    return
  }
  const out: Record<string, string> = {}
  for (const field of config.fields) {
    const str = String(values[field.key] ?? '')
    if (field.required && !str.trim()) {
      error.value = `请填写「${field.label}」`
      return
    }
    out[field.key] = str
  }
  resolveModal(out)
}
</script>

<template>
  <Teleport to="body">
    <div v-if="cfg" class="modal-overlay" @pointerdown.self="cancel">
      <form ref="formEl" class="modal-card" @submit.prevent="submit" @keydown.esc.stop="cancel">
        <h3 class="modal-title">{{ cfg.title }}</h3>
        <p v-if="cfg.message" class="modal-message">{{ cfg.message }}</p>
        <div v-for="field in cfg.fields" :key="field.key" class="modal-field">
          <label class="modal-label">{{ field.label }}</label>
          <textarea
            v-if="field.type === 'textarea'"
            v-model="values[field.key]"
            class="input"
            rows="3"
            :placeholder="field.placeholder"
          />
          <input
            v-else
            v-model="values[field.key]"
            class="input"
            :type="field.type === 'number' ? 'number' : 'text'"
            :step="field.type === 'number' ? 'any' : undefined"
            :placeholder="field.placeholder"
          />
        </div>
        <p v-if="error" class="modal-error">{{ error }}</p>
        <div class="modal-actions">
          <button type="button" class="btn" @click="cancel">{{ cfg.cancelText }}</button>
          <button type="submit" class="btn btn-primary" :class="{ 'btn-danger': cfg.danger }">
            {{ cfg.confirmText }}
          </button>
        </div>
      </form>
    </div>
  </Teleport>
</template>
