# authkit-hono

[WorkOS AuthKit](https://workos.com/docs/authkit) for [Hono](https://hono.dev): sign-in routes, encrypted session cookies with automatic refresh, organizations, roles and permissions. Runs wherever Hono runs: Node, Bun, Deno, Cloudflare Workers, or as a [Nitro 3 server entry](https://nitro.build/docs/server-entry).

```bash
pnpm add authkit-hono authkit-server @workos-inc/node
```

## Setup

```ts
import { Hono } from 'hono'
import { createAuthKit } from 'authkit-server'
import { authkitHono } from 'authkit-hono'

// WORKOS_CLIENT_ID, WORKOS_API_KEY, WORKOS_REDIRECT_URI (http://localhost:3000/auth/callback), WORKOS_COOKIE_PASSWORD
const auth = authkitHono(createAuthKit({}, { afterSignInPath: '/dashboard' }))

const app = new Hono()
  .use(auth.middleware) // first: sends the session cookies, error responses included
  .route('/auth', auth.routes) // /auth/sign-in, /auth/sign-up, /auth/callback, /auth/sign-out, /auth/session, /auth/refresh
  .use('/admin/*', auth.protect({ role: 'admin' }))
  .get('/api/me', async (c) => {
    const { user, organizationId, role } = await auth.requireAuth(c)
    return c.json({ user, organizationId, role })
  })

export default app
```

Set the callback URL as a redirect URI in the WorkOS dashboard, and `/auth/sign-in` as its sign-in endpoint. Sign out with a `POST` to `/auth/sign-out`.

## API

| | |
| --- | --- |
| `auth.middleware` | Sends the cookies AuthKit set during the request. Register it before your routes. |
| `auth.routes` | The sign-in routes, to mount with `app.route('/auth', auth.routes)`. |
| `auth.protect(rule)` | Middleware for `true` (signed in), `'guest'` (signed out) or a requirement such as `{ role: 'admin' }`. Pages are redirected to sign-in, other requests get 401 or 403. |
| `auth.getAuth(c)` | The current user or `{ user: null }`. Refreshes expired tokens, once per request. |
| `auth.requireAuth(c, requirement?)` | The current user, or a 401 / 403. |
| `auth.event(c)` | The AuthKit event of the request, for any other [`authkit-server`](../server) call. |

A requirement takes `role`, `permission`, `entitlement`, `featureFlag` and `organizationId`. A 401 or 403 renders as JSON through Hono's default error handler. With a custom `app.onError`, return `error.getResponse()` for an `AuthKitHTTPError`.

Pass `{ signInPath }` as the second argument of `authkitHono` when the routes are mounted somewhere other than `/auth`.

## License

MIT
