<script setup lang="ts">
import { defineAsyncComponent } from 'vue'
import { useAuth } from '../composables/useAuth'

withDefaults(defineProps<{
  /** Where the banner sits. */
  side?: 'top' | 'bottom'
  /** Same-origin path to land on after stopping. */
  returnTo?: string
  /** Shown as "within the <name> organization". */
  organizationName?: string
}>(), { side: 'bottom' })

// Loaded only while impersonating, so other pages carry none of its code or styles.
const ImpersonationBanner = defineAsyncComponent(() => import('./ImpersonationBanner.vue'))
const { user, impersonator } = useAuth()
</script>

<template>
  <ImpersonationBanner
    v-if="impersonator && user"
    :side="side"
    :email="user.email"
    :return-to="returnTo"
    :organization-name="organizationName"
  />
</template>
