import { Elysia } from 'elysia'
import { CDN_CACHE_HEADERS, NO_STORE, pendingCookies, toEvent, withCookies } from 'authkit-server'
import type { Auth, AuthKit, AuthKitEvent, AuthRequirement, AuthRule, SignedInAuth } from 'authkit-server'

export interface AuthKitElysiaOptions {
  /** Prefix of the sign-in, sign-up, callback, sign-out, session and refresh routes. Default `/auth`. `false` mounts none. */
  prefix?: string | false
  /** Where pages go to sign in when `protect` turns them away. Default `<prefix>/sign-in`. `false` answers 401 instead. */
  signInPath?: string | false
}

export interface AuthKitContext {
  /** The current user, refreshed if needed. Resolved once per request. */
  getAuth: () => Promise<Auth>
  /** The current user, or a 401 (signed out) / 403 (requirement not met). */
  requireAuth: (requirement?: AuthRequirement) => Promise<SignedInAuth>
  /** Apply an `authkit` rule in `beforeHandle`: pages are redirected, other requests get 401/403. */
  protect: (rule?: AuthRule) => Promise<Response | undefined>
  /** The AuthKit event of the request, for any other `authkit-server` call. */
  event: AuthKitEvent
}

/**
 * An Elysia plugin for an `authkit-server` instance. It mounts the sign-in
 * routes, adds `authkit` to the context, and sends the session cookies AuthKit
 * sets during a request, error responses included.
 */
export function authkitElysia(authkit: AuthKit, options: AuthKitElysiaOptions = {}) {
  const prefix = options.prefix ?? '/auth'
  const signInPath = options.signInPath ?? (prefix === false ? false : `${prefix}/sign-in`)
  const { handlers } = authkit

  const plugin = new Elysia({ name: 'authkit-elysia' })
    .mapResponse({ as: 'global' }, ({ request, responseValue, set }) => {
      if (responseValue instanceof Response) return withCookies(request, responseValue)
      // Elysia turns other values into a response itself (status, content
      // type): hand it the cookies through `set` instead.
      const cookies = pendingCookies(request)
      if (cookies.length === 0) return
      const headers = set.headers as Record<string, string | string[] | number | undefined>
      const current = headers['set-cookie']
      const own = current === undefined ? [] : Array.isArray(current) ? current : [String(current)]
      const names = new Set(own.map(cookie => cookie.slice(0, cookie.indexOf('=')).trim()))
      headers['set-cookie'] = [...own, ...cookies.filter(cookie => !names.has(cookie.slice(0, cookie.indexOf('=')).trim()))]
      headers['cache-control'] = NO_STORE
      for (const name of CDN_CACHE_HEADERS) Reflect.deleteProperty(headers, name)
    })
    .derive({ as: 'global' }, ({ request }): { authkit: AuthKitContext } => {
      const event = toEvent(request)
      return {
        authkit: {
          getAuth: () => authkit.getAuth(event),
          requireAuth: requirement => authkit.requireAuth(event, requirement),
          protect: (rule = true) => authkit.guard(event, rule, { signInPath }),
          event,
        },
      }
    })

  if (prefix === false) return plugin
  return plugin.group(prefix, app => app
    .get('/sign-in', ({ request }) => handlers.signIn(toEvent(request)))
    .get('/sign-up', ({ request }) => handlers.signUp(toEvent(request)))
    .get('/callback', ({ request }) => handlers.callback(toEvent(request)))
    // Every method, so the handler answers 405 with an Allow header.
    .all('/sign-out', ({ request }) => handlers.signOut(toEvent(request)))
    .get('/session', ({ request }) => handlers.session(toEvent(request)))
    .all('/refresh', ({ request }) => handlers.refresh(toEvent(request))))
}
