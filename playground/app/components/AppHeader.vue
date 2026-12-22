<script setup lang="ts">
const { user, loggedIn, signIn, signUp, signOut } = useAuth()

useHead({
  titleTemplate: title => title ? `${title} · nuxt-authkit` : 'nuxt-authkit playground',
  meta: [{ name: 'description', content: 'Playground for nuxt-authkit, WorkOS AuthKit for Nuxt.' }],
})
</script>

<template>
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
        <span class="muted">{{ user?.email }}</span>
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
</template>
