import { defineNuxtPlugin, useResponseHeader, useRuntimeConfig } from '#imports'
import { fetchAuthSession, useAuthSession } from '../composables/useAuth'

export default defineNuxtPlugin({
  name: 'authkit',
  enforce: 'pre',
  async setup(nuxtApp) {
    const session = useAuthSession()

    if (import.meta.server) {
      const value = await fetchAuthSession()
      // Keep shared caches (CDN, Nitro) from storing a page with a user in it.
      if (value.user) useResponseHeader('cache-control').value = 'private, no-store'
      return
    }

    if (session.value === undefined) {
      // Rendered without a session (cached or prerendered): load it once the
      // page is interactive, so hydration matches the HTML.
      if (nuxtApp.isHydrating && nuxtApp.payload.serverRendered) nuxtApp.hook('app:mounted', () => void fetchAuthSession())
      else await fetchAuthSession()
    }

    if (useRuntimeConfig().public.authkit.refreshOnFocus) {
      let last = Date.now()
      document.addEventListener('visibilitychange', () => {
        // Catch a sign-out or an organization switch made in another tab.
        if (document.visibilityState === 'visible' && Date.now() - last > 30_000) {
          last = Date.now()
          fetchAuthSession().catch(() => {})
        }
      })
    }
  },
})
