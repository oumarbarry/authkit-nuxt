<script setup lang="ts">
const { loggedIn, user } = useAuth()
</script>

<template>
  <div>
    <h1>{{ loggedIn ? `Welcome back, ${user?.firstName ?? user?.email}` : 'WorkOS AuthKit for Nuxt' }}</h1>
    <p class="muted">
      Sign in with any seeded user: alice@acme.test (admin, two organizations), bob@acme.test (member) or carol@acme.test (impersonated).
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
