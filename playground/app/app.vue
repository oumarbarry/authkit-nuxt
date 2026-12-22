<script setup lang="ts">
const { user, loggedIn, organizationId, signIn, signUp, signOut } = useAuth()

useHead({ title: 'nuxt-authkit playground' })
</script>

<template>
  <div class="shell">
    <header>
      <NuxtLink
        to="/"
        class="brand"
      >
        nuxt-authkit
      </NuxtLink>
      <nav>
        <NuxtLink to="/dashboard">
          Dashboard
        </NuxtLink>
        <NuxtLink to="/admin">
          Admin
        </NuxtLink>
        <NuxtLink to="/spa">
          Client only
        </NuxtLink>
        <NuxtLink to="/cached">
          Cached
        </NuxtLink>
        <NuxtLink to="/token">
          Token
        </NuxtLink>
      </nav>
      <div class="account">
        <template v-if="loggedIn">
          <span class="muted">{{ user?.email }}<template v-if="organizationId"> · {{ organizationId }}</template></span>
          <button
            class="ghost"
            @click="signOut()"
          >
            Sign out
          </button>
        </template>
        <template v-else>
          <button
            class="ghost"
            @click="signIn()"
          >
            Sign in
          </button>
          <button @click="signUp()">
            Sign up
          </button>
        </template>
      </div>
    </header>
    <main>
      <NuxtPage />
    </main>
    <AuthKitImpersonation />
  </div>
</template>

<style>
:root {
  color-scheme: light dark;
  --fg: light-dark(#18181b, #fafafa);
  --muted: light-dark(#71717a, #a1a1aa);
  --line: light-dark(#e4e4e7, #27272a);
  --card: light-dark(#ffffff, #111113);
  --bg: light-dark(#fafafa, #09090b);
  --accent: light-dark(#5b5bd6, #8b8bf5);
  font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
  background: var(--bg);
  color: var(--fg);
}
body { margin: 0; }
.shell { max-width: 960px; margin: 0 auto; padding: 0 24px 64px; }
header { display: flex; align-items: center; gap: 24px; padding: 20px 0; border-bottom: 1px solid var(--line); }
.brand { font-weight: 600; color: var(--fg); text-decoration: none; }
nav { display: flex; gap: 16px; flex: 1; }
nav a { color: var(--muted); text-decoration: none; font-size: 14px; }
nav a.router-link-active { color: var(--fg); }
.account { display: flex; align-items: center; gap: 8px; font-size: 14px; }
.muted { color: var(--muted); }
button { font: inherit; font-size: 14px; padding: 6px 12px; border-radius: 6px; border: 1px solid var(--accent); background: var(--accent); color: white; cursor: pointer; }
button.ghost { background: transparent; color: var(--fg); border-color: var(--line); }
main { padding-top: 32px; }
h1 { font-size: 24px; margin: 0 0 8px; }
.card { background: var(--card); border: 1px solid var(--line); border-radius: 8px; padding: 20px; margin-top: 16px; }
pre { margin: 0; font-size: 13px; white-space: pre-wrap; word-break: break-all; }
dl { display: grid; grid-template-columns: max-content 1fr; gap: 8px 16px; margin: 0; font-size: 14px; }
dt { color: var(--muted); }
dd { margin: 0; }
select { font: inherit; font-size: 14px; padding: 6px 8px; border-radius: 6px; border: 1px solid var(--line); background: var(--card); color: var(--fg); }
</style>
