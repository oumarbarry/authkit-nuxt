<script setup lang="ts">
const { user, organizationId, role, permissions, impersonator, switchOrganization } = useAuth()
const { data: me, refresh } = await useFetch('/api/me')

const switching = ref(false)
async function onSwitch(event: Event) {
  switching.value = true
  try {
    await switchOrganization((event.target as HTMLSelectElement).value)
    await refresh()
  }
  catch {
    alert('WorkOS refused the switch.')
  }
  finally {
    switching.value = false
  }
}
</script>

<template>
  <div>
    <h1>Dashboard</h1>
    <p class="muted">
      Rendered on the server with the session. No token reaches the browser.
    </p>
    <div class="card">
      <dl>
        <dt>User</dt><dd>{{ user?.firstName }} {{ user?.lastName }} ({{ user?.email }})</dd>
        <dt>Organization</dt>
        <dd>
          <select
            :value="organizationId"
            :disabled="switching"
            @change="onSwitch"
          >
            <option
              v-for="membership in me?.memberships ?? []"
              :key="membership.organizationId"
              :value="membership.organizationId"
            >
              {{ membership.organizationName }}
            </option>
          </select>
        </dd>
        <dt>Role</dt><dd>{{ role }}</dd>
        <dt>Permissions</dt><dd>{{ permissions.join(', ') || 'none' }}</dd>
        <dt>Impersonator</dt><dd>{{ impersonator?.email ?? 'none' }}</dd>
      </dl>
    </div>
    <div class="card">
      <p class="muted">
        <code>GET /api/me</code>, called during SSR with <code>requireAuth(event)</code>:
      </p>
      <pre>{{ me }}</pre>
    </div>
  </div>
</template>
