<script setup lang="ts">
const { loggedIn } = useAuth()
</script>

<template>
  <p id="cached">
    {{ loggedIn ? 'signed in' : 'signed out' }}
  </p>
</template>
