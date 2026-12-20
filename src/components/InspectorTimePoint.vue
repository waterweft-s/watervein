<script setup lang="ts">
import { computed } from 'vue'
import { useNovelStore } from '../store'
import { askConfirm } from '../lib/modal'

const props = defineProps<{ id: string }>()
const store = useNovelStore()
const tp = computed(() => store.content?.timePoints.find((t) => t.id === props.id) ?? null)

function onNameFocus(): void {
  store.beginTxn()
}

function onNameBlur(): void {
  if (!tp.value) return
  tp.value.name = tp.value.name.trim() || '时间点'
  store.commitTxn()
}

function onValueChange(e: Event): void {
  if (!tp.value) return
  const raw = (e.target as HTMLInputElement).value.trim()
  const n = raw === '' ? null : Number(raw)
  store.setTimePointValue(tp.value.id, n !== null && Number.isFinite(n) ? n : null)
}

async function onDelete(): Promise<void> {
  const target = tp.value
  if (!target) return
  const used = store.content?.events.filter((e) => e.timePointId === target.id).length ?? 0
  const msg =
    used > 0
      ? `删除时间点「${target.name}」后，${used} 个引用它的事件会变为未定时间。`
      : `确定删除时间点「${target.name}」吗？`
  const ok = await askConfirm('删除时间点', msg, { confirmText: '删除' })
  if (ok) store.deleteTimePoint(target.id)
}
</script>

<template>
  <template v-if="tp">
    <div class="inspector-kind">
      <span class="kind-chip kind-time">时间点</span>
    </div>

    <label class="field">
      <span class="field-label">名称 <em>*</em></span>
      <input v-model="tp.name" class="input" type="text" @focus="onNameFocus" @blur="onNameBlur" />
    </label>

    <label class="field">
      <span class="field-label">数值（可选）</span>
      <input
        class="input"
        type="number"
        step="any"
        :value="tp.value ?? ''"
        placeholder="用于自动间距，例如 1900"
        @change="onValueChange"
      />
    </label>

    <div class="inspector-note">间距默认按数值差成比例；在时间线上左右拖动时间点会改为手动间距。</div>

    <div class="inspector-actions">
      <button type="button" class="btn" @click="store.resetTimePointGaps()">恢复自动间距</button>
      <button type="button" class="btn btn-danger-ghost" @click="onDelete">删除时间点</button>
    </div>
  </template>
</template>
