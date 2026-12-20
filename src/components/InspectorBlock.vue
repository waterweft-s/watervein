<script setup lang="ts">
import { computed } from 'vue'
import { useNovelStore } from '../store'
import PersonBaseFields from './PersonBaseFields.vue'

const props = defineProps<{ id: string }>()
const store = useNovelStore()

const info = computed(() => {
  const c = store.content
  const block = c?.blocks.find((b) => b.id === props.id)
  const owner = block ? c?.persons.find((p) => p.id === block.personId) : null
  if (!block || !owner) return null
  return { block, owner }
})
</script>

<template>
  <template v-if="info">
    <div class="inspector-kind">
      <span class="kind-chip kind-participant">人物副本</span>
    </div>
    <div class="inspector-context">事件线画布上的独立副本</div>

    <PersonBaseFields :person="info.owner" />

    <div class="inspector-note">基础字段与人物库同步；删除这个副本不会影响人物库中的人物。</div>

    <div class="inspector-actions">
      <button type="button" class="btn btn-danger-ghost" @click="store.removeBlock(info.block.id)">
        删除画布副本
      </button>
    </div>
  </template>
</template>
