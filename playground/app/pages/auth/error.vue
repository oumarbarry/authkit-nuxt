<script setup lang="ts">
const route = useRoute()
const { signIn } = useAuth()

const messages: Record<string, string> = {
  pkce_cookie_missing: 'The sign-in took too long or started in another browser.',
  state_mismatch: 'The sign-in could not be verified.',
}
const message = computed(() => messages[String(route.query.error)] ?? 'Something went wrong while signing in.')

useHead({ title: 'Sign-in failed' })
</script>

<template>
  <div>
    <h1>Sign-in failed</h1>
    <p class="muted">
      {{ message }} <code>{{ route.query.error }}</code>
    </p>
    <div class="card">
      <button @click="signIn()">
        Try again
      </button>
    </div>
  </div>
</template>
