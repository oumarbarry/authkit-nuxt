<script setup lang="ts">
const { loggedIn, user, ready } = useAuth()
const renderedAt = useState('rendered-at', () => new Date().toISOString())

useHead({ title: 'Cached' })
</script>

<template>
  <div>
    <h1>Cached</h1>
    <p class="muted">
      Served from the Nitro cache for 60 seconds, to everyone. The HTML carries no session: the browser loads its own after hydration.
    </p>
    <div class="card">
      <dl>
        <dt>Rendered at</dt><dd>{{ renderedAt }}</dd>
        <dt>You</dt><dd>{{ !ready ? 'Loading…' : loggedIn ? user?.email : 'signed out' }}</dd>
      </dl>
    </div>
  </div>
</template>
