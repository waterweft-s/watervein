<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useNovelStore } from '../store'
import { askConfirm } from '../lib/modal'
import { promptLocation, promptTimePoint } from '../lib/dialogs'
import { processEventBgFile } from '../lib/image'
import EventColorPicker from './EventColorPicker.vue'

const props = defineProps<{ id: string }>()
const store = useNovelStore()
const nameInputEl = ref<HTMLInputElement | null>(null)
const timeSelectEl = ref<HTMLSelectElement | null>(null)
const bgInputEl = ref<HTMLInputElement | null>(null)
const bgBusy = ref(false)
const ev = computed(() => store.content?.events.find((e) => e.id === props.id) ?? null)

async function onBgChange(e: Event): Promise<void> {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  bgBusy.value = true
  try {
    const dataUrl = await processEventBgFile(file)
    store.setEventBgImage(props.id, dataUrl)
    store.toast('已更新事件底图')
  } catch (err) {
    store.toast(`底图上传失败：${err instanceof Error ? err.message : String(err)}`, 3600)
  } finally {
    bgBusy.value = false
  }
}

function removeBg(): void {
  store.setEventBgImage(props.id, null)
  store.toast('已移除事件底图')
}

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
  const prev = target.timePointId ?? ''
  if (value !== '__new__') {
    store.setEventTime(target.id, value || null)
    el.value = target.timePointId ?? ''
    return
  }
  el.value = prev
  try {
    const res = await promptTimePoint()
    if (!res) return
    const created = store.addTimePointForEvent(target.id, res.name, res.value)
    if (!created) {
      store.toast('时间点创建失败：找不到当前事件，请刷新页面后重试')
      return
    }
    await nextTick()
    if (timeSelectEl.value) timeSelectEl.value.value = ev.value?.timePointId ?? ''
    store.toast(`已新建时间点「${created.name}」`)
  } catch (err) {
    store.toast(`新建时间点失败：${err instanceof Error ? err.message : String(err)}`, 4000)
  }
}

async function onLocationSelect(e: Event): Promise<void> {
  const el = e.target as HTMLSelectElement
  const target = ev.value
  if (!target) return
  const value = el.value
  const prev = target.locationId ?? ''
  if (value !== '__new__') {
    store.setEventLocation(target.id, value || null)
    el.value = target.locationId ?? ''
    return
  }
  el.value = prev
  const res = await promptLocation()
  if (!res) return
  const id = store.addLocation({ select: false })
  if (!id) {
    store.toast('地点创建失败，请重试')
    return
  }
  store.transact(() => {
    const loc = store.content?.locations.find((l) => l.id === id)
    if (loc) {
      loc.name = res.name
      loc.description = res.description
    }
  })
  store.setEventLocation(target.id, id)
  await nextTick()
  el.value = target.locationId ?? ''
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
      <select ref="timeSelectEl" class="input" :value="ev.timePointId ?? ''" @change="onTimeSelect">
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

    <div class="field">
      <span class="field-label">底图</span>
      <div class="ev-bg-editor">
        <div class="ev-bg-preview" :class="{ empty: !ev.bgImage }">
          <img v-if="ev.bgImage" :src="ev.bgImage" alt="事件底图" draggable="false" />
          <span v-else>无底图</span>
        </div>
        <div class="avatar-actions">
          <button type="button" class="btn btn-xs" :disabled="bgBusy" @click="bgInputEl?.click()">
            {{ bgBusy ? '处理中…' : ev.bgImage ? '更换底图' : '上传底图' }}
          </button>
          <button v-if="ev.bgImage" type="button" class="btn btn-xs" @click="removeBg">移除</button>
          <input ref="bgInputEl" type="file" accept="image/*" class="hidden-input" @change="onBgChange" />
        </div>
      </div>
    </div>

    <div class="field" title="该事件接出的因果线用这个颜色；没有底图时事件框也用这个颜色">
      <span class="field-label">颜色</span>
      <EventColorPicker :model-value="ev.color" @update:model-value="store.setEventColor(ev.id, $event)" />
    </div>

    <div v-if="ev.participants.length" class="inspector-note">
      已包含 {{ ev.participants.length }} 位人物。点击画布事件里的人物副本，可为 TA 单独填写「在本事件中的表现」。
    </div>
    <div v-else class="inspector-note">把人物从左侧拖进事件，事件会自动膨胀包住。</div>

    <div class="inspector-actions">
      <button type="button" class="btn btn-danger-ghost" @click="onDelete">删除事件</button>
    </div>
  </template>
</template>
