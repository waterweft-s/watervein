<script setup lang="ts">
import { useNovelStore } from '../store'

const store = useNovelStore()
</script>

<template>
  <Teleport to="body">
    <div class="toast-host" aria-live="polite">
      <TransitionGroup name="toast">
        <div v-for="t in store.toasts" :key="t.id" class="toast">{{ t.text }}</div>
      </TransitionGroup>
    </div>
  </Teleport>
</template>
