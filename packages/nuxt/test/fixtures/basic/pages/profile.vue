<script setup lang="ts">
definePageMeta({ authkit: true })
const { data } = await useFetch('/api/me')
</script>

<template>
  <pre id="profile">{{ JSON.stringify(data) }}</pre>
</template>
