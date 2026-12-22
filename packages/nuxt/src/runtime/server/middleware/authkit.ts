import { evaluateRule } from 'h3-authkit/rules'
import { AuthKitHTTPError } from 'h3-authkit'
import { defineEventHandler, getRequestHeader, useRuntimeConfig } from 'nuxt/server'
import { rules, sensitive } from '#authkit/rules'
import { createRuleMatcher } from '../../rules'
import { useAuthKit } from '../utils/authkit'

const matchRule = createRuleMatcher(rules, sensitive)

const redirect = (location: string) => new Response(null, { status: 302, headers: { location, 'cache-control': 'no-store' } })

export default defineEventHandler(async (event) => {
  const authkit = useAuthKit()
  // The Vue app reads the session through this during SSR. Internal fetches
  // share `event.context`, so keep the page request's own binding.
  event.context.authkitSession ??= async () => authkit.toClientSession(event, await authkit.getAuth(event))

  const { app: { baseURL }, public: { authkit: options } } = useRuntimeConfig()
  const path = event.url.pathname.startsWith(baseURL) ? `/${event.url.pathname.slice(baseURL.length)}` : event.url.pathname
  if (Object.values(options.routes).includes(path)) return

  const rule = matchRule(path)
  if (rule === undefined || rule === false) return

  const outcome = evaluateRule(await authkit.getAuth(event), rule)
  if (outcome === 'allow') return

  const wantsPage = event.req.method === 'GET' && (getRequestHeader(event, 'accept') ?? '').includes('text/html')
  if (outcome === 'sign-in') {
    if (!wantsPage || !options.routes.signIn) throw new AuthKitHTTPError({ status: 401, message: 'Unauthorized' })
    const returnTo = new URLSearchParams({ returnTo: event.url.pathname + event.url.search })
    return redirect(`${baseURL.replace(/\/$/, '')}${options.routes.signIn}?${returnTo}`)
  }
  if (outcome === 'signed-in') {
    if (wantsPage) return redirect(baseURL.replace(/\/$/, '') + options.redirects.afterSignIn)
    return
  }
  throw new AuthKitHTTPError({ status: 403, message: 'Forbidden' })
})
