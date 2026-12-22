<script setup lang="ts">
const { loggedIn, user } = useAuth()
const name = computed(() => user.value?.firstName || user.value?.email)
</script>

<template>
  <div>
    <h1>{{ loggedIn ? `Welcome back, ${name}` : 'WorkOS AuthKit for Nuxt' }}</h1>
    <p class="muted">
      With the local emulator, sign in as alice@acme.test (admin, two organizations), bob@acme.test (member), carol@acme.test (impersonated) or dave@example.test (no organization).
    </p>
    <div class="card">
      <dl>
        <dt>Dashboard</dt><dd>Route rule <code>authkit: true</code>, rendered on the server with the session.</dd>
        <dt>Admin</dt><dd>Route rule <code>authkit: { role: 'admin' }</code>, on the page and its API.</dd>
        <dt>Client only</dt><dd><code>ssr: false</code>: the session loads in the browser.</dd>
        <dt>Cached</dt><dd><code>swr</code>: the cached HTML never contains a user.</dd>
        <dt>Token</dt><dd><code>useAccessToken()</code> for calling APIs from the browser.</dd>
      </dl>
    </div>
  </div>
</template>
