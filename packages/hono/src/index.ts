import { Hono } from 'hono'
import type { Context, MiddlewareHandler } from 'hono'
import { toEvent, withCookies } from 'authkit-server'
import type { Auth, AuthKit, AuthKitEvent, AuthRequirement, AuthRule, SignedInAuth } from 'authkit-server'

export interface AuthKitHonoOptions {
  /** Where pages go to sign in when `protect` turns them away. Default `/auth/sign-in`. `false` answers 401 instead. */
  signInPath?: string | false
}

export interface AuthKitHono {
  /** Sends the session cookies AuthKit set during a request, error responses included. Register it before your routes. */
  middleware: MiddlewareHandler
  /** `GET /sign-in`, `GET /sign-up`, `GET /callback`, `POST /sign-out`, `GET /session`, `POST /refresh`. Mount with `app.route('/auth', auth.routes)`. */
  routes: Hono
  /** Middleware that applies an `authkit` rule: `true`, `'guest'` or a requirement. Pages are redirected, other requests get 401/403. */
  protect: (rule?: AuthRule) => MiddlewareHandler
  /** The current user, refreshed if needed. Resolved once per request. */
  getAuth: (c: Context) => Promise<Auth>
  /** The current user, or a 401 (signed out) / 403 (requirement not met). */
  requireAuth: (c: Context, requirement?: AuthRequirement) => Promise<SignedInAuth>
  /** The AuthKit event of the request, for any other `authkit-server` call. */
  event: (c: Context) => AuthKitEvent
}

/**
 * Hono bindings for an `authkit-server` instance. A thrown 401/403 renders as
 * JSON through Hono's default error handler; a custom `app.onError` should
 * return `error.getResponse()` for `AuthKitHTTPError`.
 */
export function authkitHono(authkit: AuthKit, options: AuthKitHonoOptions = {}): AuthKitHono {
  const event = (c: Context) => toEvent(c.req.raw)
  const { handlers } = authkit
  return {
    middleware: async (c, next) => {
      await next()
      const res = withCookies(c.req.raw, c.res)
      // Assigning a new response makes Hono merge the old one into it, which
      // drops the new response's cookies. Clearing first skips the merge.
      if (res !== c.res) c.res = undefined
      c.res = res
    },
    routes: new Hono()
      .get('/sign-in', c => handlers.signIn(event(c)))
      .get('/sign-up', c => handlers.signUp(event(c)))
      .get('/callback', c => handlers.callback(event(c)))
      // Every method, so the handler answers 405 with an Allow header.
      .all('/sign-out', c => handlers.signOut(event(c)))
      .get('/session', c => handlers.session(event(c)))
      .all('/refresh', c => handlers.refresh(event(c))),
    protect: (rule = true) => async (c, next) => {
      const response = await authkit.guard(event(c), rule, { signInPath: options.signInPath })
      if (response) return response
      await next()
    },
    getAuth: c => authkit.getAuth(event(c)),
    requireAuth: (c, requirement) => authkit.requireAuth(event(c), requirement),
    event,
  }
}
