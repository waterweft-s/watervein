<script setup lang="ts">
import { computed } from 'vue'
import { useNovelStore } from '../store'
import PersonBaseFields from './PersonBaseFields.vue'

const props = defineProps<{ id: string; eventId: string }>()
const store = useNovelStore()

const info = computed(() => {
  const ev = store.content?.events.find((e) => e.id === props.eventId)
  const pt = ev?.participants.find((p) => p.id === props.id)
  const owner = pt ? store.content?.persons.find((p) => p.id === pt.personId) : null
  if (!ev || !pt || !owner) return null
  return { ev, pt, owner }
})
</script>

<template>
  <template v-if="info">
    <div class="inspector-kind">
      <span class="kind-chip kind-participant">人物副本</span>
    </div>
    <div class="inspector-context">属事件「{{ info.ev.name }}」</div>

    <PersonBaseFields :person="info.owner" />

    <label class="field field-accent">
      <span class="field-label">在本事件中的表现 <small>仅此副本</small></span>
      <textarea
        v-model="info.pt.note"
        class="input"
        rows="5"
        :placeholder="`TA 在「${info.ev.name}」里做了什么、起了什么作用……`"
        @focus="store.beginTxn()"
        @blur="store.commitTxn()"
      />
    </label>

    <div class="inspector-note">
      上面的基础字段与人物库及其他事件副本实时同步；「在本事件中的表现」只属于当前事件。
    </div>

    <div class="inspector-actions">
      <button
        type="button"
        class="btn btn-danger-ghost"
        @click="store.removeParticipant(info.ev.id, info.pt.id)"
      >
        从本事件移除
      </button>
    </div>
  </template>
</template>
