<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useNovelStore } from '../store'
import { askConfirm } from '../lib/modal'
import EventColorPicker from './EventColorPicker.vue'

const props = defineProps<{ id: string }>()
const store = useNovelStore()
const nameInputEl = ref<HTMLInputElement | null>(null)
const loc = computed(() => store.content?.locations.find((l) => l.id === props.id) ?? null)

watch(
  () => store.focusNameNonce,
  async () => {
    await nextTick()
    nameInputEl.value?.focus()
    nameInputEl.value?.select()
  },
)

function commitName(): void {
  const target = loc.value
  if (!target) return
  target.name = target.name.trim() || '未命名地点'
  store.commitTxn()
}

async function onDelete(): Promise<void> {
  const target = loc.value
  if (!target) return
  const ok = await askConfirm(
    '删除地点',
    `确定删除地点「${target.name}」吗？其中的事件会保留，但地点字段会被清空。`,
    { confirmText: '删除' },
  )
  if (ok) store.deleteSelected()
}
</script>

<template>
  <template v-if="loc">
    <div class="inspector-kind">
      <span class="kind-chip kind-location">地点</span>
    </div>

    <label class="field">
      <span class="field-label">名字 <em>*</em></span>
      <input ref="nameInputEl" v-model="loc.name" class="input" type="text" @focus="store.beginTxn()" @blur="commitName" />
    </label>

    <label class="field">
      <span class="field-label">描述</span>
      <textarea
        v-model="loc.description"
        class="input"
        rows="5"
        placeholder="地图上的氛围、地标、势力……"
        @focus="store.beginTxn()"
        @blur="store.commitTxn()"
      />
    </label>

    <div class="field" title="地图线上指针图标的颜色">
      <span class="field-label">指针颜色</span>
      <EventColorPicker :model-value="loc.color" @update:model-value="store.setLocationColor(loc.id, $event)" />
    </div>

    <div class="inspector-note">在地图线里直接拖动指针摆放；鼠标移到指针上会展开其中的事件。</div>

    <div class="inspector-actions">
      <button type="button" class="btn btn-danger-ghost" @click="onDelete">删除地点</button>
    </div>
  </template>
</template>
