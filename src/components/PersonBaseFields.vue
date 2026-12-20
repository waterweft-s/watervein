<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import type { PersonItem } from '../types'
import { useNovelStore } from '../store'
import { promptRole } from '../lib/dialogs'
import { processAvatarFile } from '../lib/image'
import { initialOf } from '../lib/utils'

const props = defineProps<{ person: PersonItem; kindLabel?: string }>()
const store = useNovelStore()
const nameInputEl = ref<HTMLInputElement | null>(null)
const avatarInputEl = ref<HTMLInputElement | null>(null)
const avatarBusy = ref(false)

async function onAvatarChange(e: Event): Promise<void> {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  avatarBusy.value = true
  try {
    const dataUrl = await processAvatarFile(file)
    store.setPersonAvatar(props.person.id, dataUrl)
    store.toast('已更新人物头像')
  } catch (err) {
    store.toast(`头像上传失败：${err instanceof Error ? err.message : String(err)}`, 3600)
  } finally {
    avatarBusy.value = false
  }
}

function removeAvatar(): void {
  store.setPersonAvatar(props.person.id, null)
  store.toast('已移除人物头像')
}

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
  <div class="field">
    <span class="field-label">头像</span>
    <div class="avatar-editor">
      <span class="avatar-preview" :style="{ background: person.color }">
        <img v-if="person.avatar" :src="person.avatar" alt="人物头像" draggable="false" />
        <template v-else>{{ initialOf(person.name) }}</template>
      </span>
      <div class="avatar-actions">
        <button type="button" class="btn btn-xs" :disabled="avatarBusy" @click="avatarInputEl?.click()">
          {{ avatarBusy ? '处理中…' : person.avatar ? '更换头像' : '上传头像' }}
        </button>
        <button v-if="person.avatar" type="button" class="btn btn-xs" @click="removeAvatar">移除</button>
        <input
          ref="avatarInputEl"
          type="file"
          accept="image/*"
          class="hidden-input"
          @change="onAvatarChange"
        />
      </div>
    </div>
  </div>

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
