<script setup lang="ts">
const { session, ready } = useAuth()

useHead({ title: 'Client only' })
</script>

<template>
  <div>
    <h1>Client only</h1>
    <p class="muted">
      This page skips server rendering. The module loaded the session from <code>/_authkit/session</code> before the route guard ran.
    </p>
    <div class="card">
      <pre>{{ ready ? session : 'Loading…' }}</pre>
    </div>
  </div>
</template>
