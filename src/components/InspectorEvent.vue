<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useNovelStore } from '../store'
import { askConfirm } from '../lib/modal'
import { promptLocation, promptTimePoint } from '../lib/dialogs'

const props = defineProps<{ id: string }>()
const store = useNovelStore()
const nameInputEl = ref<HTMLInputElement | null>(null)
const ev = computed(() => store.content?.events.find((e) => e.id === props.id) ?? null)

watch(
  () => store.focusNameNonce,
  async () => {
    await nextTick()
    nameInputEl.value?.focus()
    nameInputEl.value?.select()
  },
)

function commitName(): void {
  const target = ev.value
  if (!target) return
  const trimmed = target.name.trim()
  target.name = trimmed || '未命名事件'
  store.commitTxn()
}

async function onTimeSelect(e: Event): Promise<void> {
  const el = e.target as HTMLSelectElement
  const target = ev.value
  if (!target) return
  const value = el.value
  if (value === '__new__') {
    const res = await promptTimePoint()
    if (!res) {
      el.value = target.timePointId ?? ''
      return
    }
    const id = store.addTimePoint(res.name, res.value, false)
    store.setEventTime(target.id, id)
    el.value = target.timePointId ?? ''
    return
  }
  store.setEventTime(target.id, value || null)
}

async function onLocationSelect(e: Event): Promise<void> {
  const el = e.target as HTMLSelectElement
  const target = ev.value
  if (!target) return
  const value = el.value
  if (value === '__new__') {
    const res = await promptLocation()
    if (!res) {
      el.value = target.locationId ?? ''
      return
    }
    const id = store.addLocation({ select: false })
    store.transact(() => {
      const loc = store.content?.locations.find((l) => l.id === id)
      if (loc) {
        loc.name = res.name
        loc.description = res.description
      }
    })
    store.setEventLocation(target.id, id)
    el.value = target.locationId ?? ''
    return
  }
  store.setEventLocation(target.id, value || null)
}

async function onDelete(): Promise<void> {
  const target = ev.value
  if (!target) return
  const ok = await askConfirm('删除事件', `确定删除事件「${target.name}」吗？`, { confirmText: '删除' })
  if (ok) store.deleteSelected()
}
</script>

<template>
  <template v-if="ev">
    <div class="inspector-kind">
      <span class="kind-chip kind-event">事件</span>
    </div>

    <label class="field">
      <span class="field-label">名字 <em>*</em></span>
      <input ref="nameInputEl" v-model="ev.name" class="input" type="text" @focus="store.beginTxn()" @blur="commitName" />
    </label>

    <label class="field">
      <span class="field-label">时间</span>
      <select class="input" :value="ev.timePointId ?? ''" @change="onTimeSelect">
        <option value="__new__">+ 新时间点</option>
        <option value="">无时间</option>
        <option v-for="tp in store.resolvedTimePoints" :key="tp.id" :value="tp.id">{{ tp.name }}</option>
      </select>
    </label>

    <label class="field">
      <span class="field-label">地点</span>
      <select class="input" :value="ev.locationId ?? ''" @change="onLocationSelect">
        <option value="__new__">+ 新地点</option>
        <option value="">无地点</option>
        <option v-for="loc in store.content?.locations ?? []" :key="loc.id" :value="loc.id">{{ loc.name }}</option>
      </select>
    </label>

    <label class="field">
      <span class="field-label">描述</span>
      <textarea
        v-model="ev.description"
        class="input"
        rows="6"
        placeholder="发生了什么，转折点是什么……"
        @focus="store.beginTxn()"
        @blur="store.commitTxn()"
      />
    </label>

    <div v-if="ev.participants.length" class="inspector-note">
      已包含 {{ ev.participants.length }} 位人物。点击画布事件里的人物副本，可为 TA 单独填写「在本事件中的表现」。
    </div>
    <div v-else class="inspector-note">把人物从左侧拖进事件，事件会自动膨胀包住。</div>

    <div class="inspector-actions">
      <button type="button" class="btn btn-danger-ghost" @click="onDelete">删除事件</button>
    </div>
  </template>
</template>
