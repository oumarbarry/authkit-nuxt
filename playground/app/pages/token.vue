<script setup lang="ts">
const { loggedIn } = useAuth()
const { getAccessToken } = useAccessToken()
const claims = ref<Record<string, unknown> | null>(null)

async function load() {
  const token = await getAccessToken()
  claims.value = token ? JSON.parse(atob(token.split('.')[1]!.replace(/-/g, '+').replace(/_/g, '/'))) : null
}

useHead({ title: 'Access token' })
</script>

<template>
  <div>
    <h1>Access token</h1>
    <p class="muted">
      With <code>clientAccessToken: true</code>, <code>useAccessToken()</code> fetches a token for your own APIs and renews it before it expires.
    </p>
    <div class="card">
      <button
        :disabled="!loggedIn"
        @click="load"
      >
        Get token
      </button>
      <pre
        v-if="claims"
        class="spaced"
      >{{ claims }}</pre>
    </div>
  </div>
</template>
