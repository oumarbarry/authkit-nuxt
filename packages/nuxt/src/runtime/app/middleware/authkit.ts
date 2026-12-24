import { evaluateRule } from 'authkit-h3/rules'
import type { AuthRule } from 'authkit-h3'
import { rules, sensitive } from '#build/authkit/rules.mjs'
import { abortNavigation, createError, defineNuxtRouteMiddleware, navigateTo, useNuxtApp, useRuntimeConfig } from '#imports'
import { createRuleMatcher } from '../../rules'
import { fetchAuthSession, useAuthSession } from '../composables/useAuth'

const matchRule = createRuleMatcher(rules, sensitive)

export default defineNuxtRouteMiddleware(async (to) => {
  const { routes, redirects } = useRuntimeConfig().public.authkit
  const rule = (to.meta.authkit as AuthRule | undefined) ?? matchRule(to.path)
  if (rule === undefined || rule === false) return

  // The server already checked the page it rendered.
  const nuxtApp = useNuxtApp()
  if (import.meta.client && nuxtApp.isHydrating && nuxtApp.payload.serverRendered) return

  const session = useAuthSession().value ?? await fetchAuthSession()
  const outcome = evaluateRule(session, rule)
  if (outcome === 'sign-in') {
    return navigateTo(`${routes.signIn}?${new URLSearchParams({ returnTo: to.fullPath })}`, { external: true })
  }
  if (outcome === 'signed-in') return navigateTo(redirects.afterSignIn)
  // fatal: show the error page, as a server-rendered request would get.
  if (outcome === 'forbidden') return abortNavigation(createError({ status: 403, statusText: 'Forbidden', fatal: true }))
})
