<script setup lang="ts">
const { user, loggedIn } = useAuth()
</script>

<template>
  <p id="state">
    {{ loggedIn ? `signed in as ${user?.email}` : 'signed out' }}
  </p>
</template>
