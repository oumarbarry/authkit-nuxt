import { createRuleMatcher } from 'authkit-server/rules'
import { defineEventHandler, useRuntimeConfig } from 'nuxt/server'
import { rules, sensitive } from '#authkit/rules'
import { useAuthKit } from '../utils/authkit'

const matchRule = createRuleMatcher(rules, sensitive)

export default defineEventHandler(async (event) => {
  const authkit = useAuthKit()
  // The Vue app reads the session through this during SSR. Internal fetches
  // share `event.context`, so keep the page request's own binding.
  event.context.authkitSession ??= async () => authkit.toClientSession(event, await authkit.getAuth(event))

  const { app: { baseURL }, public: { authkit: options } } = useRuntimeConfig()
  const path = event.url.pathname.startsWith(baseURL) ? `/${event.url.pathname.slice(baseURL.length)}` : event.url.pathname
  if (Object.values(options.routes).includes(path)) return
  return authkit.guard(event, matchRule(path), { signInPath: options.routes.signIn, basePath: baseURL })
})
