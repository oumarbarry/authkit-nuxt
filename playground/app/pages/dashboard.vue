<script setup lang="ts">
const { user, organizationId, role, permissions, impersonator, switchOrganization } = useAuth()
const { data: me, refresh } = await useFetch('/api/me')

useHead({ title: 'Dashboard' })

const name = computed(() => [user.value?.firstName, user.value?.lastName].filter(Boolean).join(' '))
const memberships = computed(() => me.value?.memberships ?? [])
const current = computed(() => memberships.value.find(m => m.organizationId === organizationId.value))

const switching = ref(false)
const switchError = ref('')

async function onSwitch(event: Event) {
  const select = event.target as HTMLSelectElement
  switching.value = true
  switchError.value = ''
  try {
    await switchOrganization(select.value)
    await refresh()
  }
  catch {
    select.value = organizationId.value ?? ''
    switchError.value = 'WorkOS refused the switch.'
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
        <dt>User</dt>
        <dd>
          {{ name || user?.email }}<span
            v-if="name"
            class="muted"
          > ({{ user?.email }})</span>
        </dd>
        <dt>Organization</dt>
        <dd>
          <span
            v-if="!memberships.length"
            class="muted"
          >none</span>
          <span v-else-if="memberships.length === 1 && current">{{ current.organizationName }}</span>
          <template v-else>
            <select
              :value="organizationId ?? ''"
              :disabled="switching"
              aria-label="Organization"
              @change="onSwitch"
            >
              <option
                v-if="!current"
                value=""
                disabled
              >
                Choose an organization
              </option>
              <option
                v-for="membership in memberships"
                :key="membership.organizationId"
                :value="membership.organizationId"
              >
                {{ membership.organizationName }}
              </option>
            </select>
            <span
              v-if="switchError"
              class="error"
              role="alert"
            >{{ switchError }}</span>
          </template>
        </dd>
        <dt>Role</dt>
        <dd :class="{ muted: !role }">
          {{ role ?? 'none' }}
        </dd>
        <dt>Permissions</dt>
        <dd :class="{ muted: !permissions.length }">
          {{ permissions.join(', ') || 'none' }}
        </dd>
        <dt>Impersonator</dt>
        <dd :class="{ muted: !impersonator }">
          {{ impersonator?.email ?? 'none' }}
        </dd>
      </dl>
    </div>
    <div class="card">
      <p class="muted flush">
        <code>GET /api/me</code>, called during SSR with <code>requireAuth(event)</code>:
      </p>
      <pre>{{ me }}</pre>
    </div>
  </div>
</template>
