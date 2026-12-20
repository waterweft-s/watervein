<script setup lang="ts">
import { computed } from 'vue'
import { useNovelStore } from '../store'
import EventColorPicker from './EventColorPicker.vue'

const props = defineProps<{ id: string }>()
const store = useNovelStore()

const info = computed(() => {
  const c = store.content
  const link = c?.links?.find((l) => l.id === props.id)
  if (!c || !link) return null
  const from = c.events.find((e) => e.id === link.from)
  const to = c.events.find((e) => e.id === link.to)
  if (!from || !to) return null
  return { link, from, to }
})
</script>

<template>
  <template v-if="info">
    <div class="inspector-kind">
      <span class="kind-chip kind-link">因果连线</span>
    </div>

    <div class="link-route">
      <button type="button" class="link-event" @click="store.select({ kind: 'event', id: info.from.id })">
        {{ info.from.name }}
      </button>
      <span class="link-arrow" aria-hidden="true">→</span>
      <button type="button" class="link-event" @click="store.select({ kind: 'event', id: info.to.id })">
        {{ info.to.name }}
      </button>
    </div>

    <div class="field" title="连线颜色由接出事件决定；在这里调整会同时修改该事件的颜色">
      <span class="field-label">连线颜色（跟随接出事件）</span>
      <EventColorPicker
        :model-value="info.from.color"
        @update:model-value="store.setEventColor(info.from.id, $event)"
      />
    </div>

    <div class="inspector-note">
      表示「{{ info.from.name }}」是「{{ info.to.name }}」的前因。连线只是关系标记，不会改动两个事件的位置。
    </div>

    <div class="inspector-actions">
      <button type="button" class="btn btn-danger-ghost" @click="store.deleteLink(info.link.id)">删除连线</button>
    </div>
  </template>
</template>
