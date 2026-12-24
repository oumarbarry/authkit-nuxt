import { H3 } from 'h3'
import type { H3Event, Middleware } from 'h3'
import type { Auth, AuthKit, AuthRequirement, AuthRule, SignedInAuth } from 'authkit-server'

export interface AuthKitH3Options {
  /** Where pages go to sign in when `protect` turns them away. Default `/auth/sign-in`. `false` answers 401 instead. */
  signInPath?: string | false
}

export interface AuthKitH3 {
  /** `GET /sign-in`, `GET /sign-up`, `GET /callback`, `POST /sign-out`, `GET /session`, `POST /refresh`. Mount with `app.mount('/auth', auth.routes)`. */
  routes: H3
  /** Middleware that applies an `authkit` rule: `true`, `'guest'` or a requirement. Pages are redirected, other requests get 401/403. */
  protect: (rule?: AuthRule) => Middleware
  /** The current user, refreshed if needed. Resolved once per request. */
  getAuth: (event: H3Event) => Promise<Auth>
  /** The current user, or a 401 (signed out) / 403 (requirement not met). */
  requireAuth: (event: H3Event, requirement?: AuthRequirement) => Promise<SignedInAuth>
}

/**
 * h3 v2 bindings for an `authkit-server` instance. h3 sends the cookies
 * AuthKit sets and renders a thrown 401/403 on its own, so nothing else is
 * needed.
 */
export function authkitH3(authkit: AuthKit, options: AuthKitH3Options = {}): AuthKitH3 {
  const { handlers } = authkit
  return {
    routes: new H3()
      .get('/sign-in', event => handlers.signIn(event))
      .get('/sign-up', event => handlers.signUp(event))
      .get('/callback', event => handlers.callback(event))
      // Every method, so the handler answers 405 with an Allow header.
      .all('/sign-out', event => handlers.signOut(event))
      .get('/session', event => handlers.session(event))
      .all('/refresh', event => handlers.refresh(event)),
    protect: (rule = true) => event => authkit.guard(event, rule, { signInPath: options.signInPath }),
    getAuth: event => authkit.getAuth(event),
    requireAuth: (event, requirement) => authkit.requireAuth(event, requirement),
  }
}
