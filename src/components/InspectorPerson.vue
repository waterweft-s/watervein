<script setup lang="ts">
import { computed } from 'vue'
import { useNovelStore } from '../store'
import { askConfirm } from '../lib/modal'
import { initialOf, rgba } from '../lib/utils'
import PersonBaseFields from './PersonBaseFields.vue'

const props = defineProps<{ id: string }>()
const store = useNovelStore()
const person = computed(() => store.content?.persons.find((p) => p.id === props.id) ?? null)

async function onDelete(): Promise<void> {
  const p = person.value
  if (!p) return
  const used = store.content?.events.filter((e) => e.participants.some((x) => x.personId === p.id)).length ?? 0
  const blocks = store.content?.blocks.filter((b) => b.personId === p.id).length ?? 0
  const copies: string[] = []
  if (used > 0) copies.push(`${used} 个事件里的副本`)
  if (blocks > 0) copies.push(`${blocks} 个画布副本`)
  const message =
    copies.length > 0
      ? `确定删除人物「${p.name}」吗？该人物还有${copies.join('、')}，会一并移除。`
      : `确定删除人物「${p.name}」吗？`
  const ok = await askConfirm('删除人物', message, { confirmText: '删除' })
  if (ok) store.deleteSelected()
}

function resetChartY(): void {
  store.transact(() => {
    if (person.value) person.value.chartY = null
  })
}
</script>

<template>
  <template v-if="person">
    <div class="inspector-kind">
      <span class="kind-chip" :style="{ background: rgba(person.color, 0.16), color: person.color }">
        {{ initialOf(person.name) }} · 人物
      </span>
    </div>

    <PersonBaseFields :person="person" />

    <div v-if="person.chartY !== null" class="inspector-note">
      <span>已在人物线中手动调整过这个人物的高度。</span>
      <button type="button" class="text-btn" @click="resetChartY">恢复默认高度</button>
    </div>

    <div class="inspector-actions">
      <button type="button" class="btn btn-danger-ghost" @click="onDelete">删除人物</button>
    </div>
  </template>
</template>
