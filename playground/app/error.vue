<script setup lang="ts">
import type { NuxtError } from '#app'

const props = defineProps<{ error: NuxtError }>()

const status = computed(() => props.error.status ?? props.error.statusCode)
const copy = computed(() => {
  if (status.value === 403) return { title: 'Not allowed', text: 'This page needs a role you do not have in your current organization.' }
  if (status.value === 404) return { title: 'Page not found', text: 'Nothing lives at this address.' }
  return { title: 'Something went wrong', text: props.error.message }
})

useHead({ title: () => copy.value.title })
</script>

<template>
  <div class="shell">
    <AppHeader />
    <main>
      <p class="muted">
        {{ status }}
      </p>
      <h1>{{ copy.title }}</h1>
      <p class="muted">
        {{ copy.text }}
      </p>
      <button @click="clearError({ redirect: '/' })">
        Back home
      </button>
    </main>
  </div>
</template>
