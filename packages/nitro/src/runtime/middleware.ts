import { createRuleMatcher } from 'authkit-server/rules'
import type { H3Event } from 'nitro/h3'
import { options, rules } from '#authkit/config'
import { useAuthKit } from './server'

// ponytail: case-insensitive matching, so `/Admin` is guarded like `/admin`.
const matchRule = createRuleMatcher(rules, false)
const own = new Set(Object.values(options.routes).filter(Boolean))
const base = options.baseURL.replace(/\/$/, '')

/** Applies the `authkit` route rule of the request: allows, redirects to sign-in, or throws 401/403. */
export default function guard(event: H3Event) {
  const { pathname } = event.url
  const path = base && pathname.startsWith(base) ? pathname.slice(base.length) || '/' : pathname
  if (own.has(path)) return
  return useAuthKit().guard(event, matchRule(path), { signInPath: options.routes.signIn && base + options.routes.signIn, basePath: '' })
}
