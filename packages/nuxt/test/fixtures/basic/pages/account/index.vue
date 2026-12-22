<script setup lang="ts">
const { user, organizationId, role, permissions } = useAuth()
</script>

<template>
  <pre id="account">{{ JSON.stringify({ email: user?.email, organizationId, role, permissions }) }}</pre>
</template>
