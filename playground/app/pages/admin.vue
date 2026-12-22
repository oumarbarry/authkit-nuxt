<script setup lang="ts">
const { data } = await useFetch('/api/admin/stats')
</script>

<template>
  <div>
    <h1>Admin</h1>
    <p class="muted">
      Only users with the admin role in the current organization get here.
    </p>
    <div class="card">
      <pre>{{ data }}</pre>
    </div>
  </div>
</template>
