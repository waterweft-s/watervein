<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import type { PersonItem } from '../types'
import { useNovelStore } from '../store'
import { promptRole } from '../lib/dialogs'

const props = defineProps<{ person: PersonItem; kindLabel?: string }>()
const store = useNovelStore()
const nameInputEl = ref<HTMLInputElement | null>(null)

const roleOptions = computed(() => {
  const roles = store.content?.roles ?? []
  if (props.person.role && !roles.includes(props.person.role)) return [...roles, props.person.role]
  return roles
})

watch(
  () => store.focusNameNonce,
  async () => {
    await nextTick()
    nameInputEl.value?.focus()
    nameInputEl.value?.select()
  },
)

function commitName(): void {
  const trimmed = props.person.name.trim()
  props.person.name = trimmed || '未命名人物'
  store.commitTxn()
}

function onRoleSelect(e: Event): void {
  const el = e.target as HTMLSelectElement
  const value = el.value
  const c = store.content
  if (!c) return
  if (value === '__new__') {
    promptRole().then((name) => {
      if (!name) {
        el.value = props.person.role
        return
      }
      store.transact(() => {
        if (!c.roles.includes(name)) c.roles.push(name)
        props.person.role = name
      })
    })
    return
  }
  store.transact(() => {
    props.person.role = value
  })
}
</script>

<template>
  <label class="field">
    <span class="field-label">名字 <em>*</em></span>
    <input
      ref="nameInputEl"
      v-model="person.name"
      class="input"
      type="text"
      @focus="store.beginTxn()"
      @blur="commitName"
    />
  </label>

  <label class="field">
    <span class="field-label">定位</span>
    <select class="input" :value="person.role" @change="onRoleSelect">
      <option value="__new__">+ 新增定位类型</option>
      <option v-for="r in roleOptions" :key="r" :value="r">{{ r }}</option>
    </select>
  </label>

  <label class="field">
    <span class="field-label">身份</span>
    <input
      v-model="person.identity"
      class="input"
      type="text"
      placeholder="例如：没落家族的第七代继承人"
      @focus="store.beginTxn()"
      @blur="store.commitTxn()"
    />
  </label>

  <label class="field">
    <span class="field-label">阵营</span>
    <input
      v-model="person.faction"
      class="input"
      type="text"
      placeholder="例如：北境议会"
      @focus="store.beginTxn()"
      @blur="store.commitTxn()"
    />
  </label>

  <label class="field">
    <span class="field-label">描述</span>
    <textarea
      v-model="person.description"
      class="input"
      rows="4"
      placeholder="外貌、性格、动机、秘密……"
      @focus="store.beginTxn()"
      @blur="store.commitTxn()"
    />
  </label>
</template>
