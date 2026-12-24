# authkit-h3

[WorkOS AuthKit](https://workos.com/docs/authkit) for [h3](https://h3.dev) v2: sign-in routes, encrypted session cookies with automatic refresh, organizations, roles and permissions.

For Nitro 3, [`authkit-nitro`](../nitro) sets this up in one line. For Nuxt, use [`authkit-nuxt`](../nuxt). For h3 v1, use [`authkit-server`](../server) directly.

```bash
pnpm add authkit-h3 authkit-server @workos-inc/node
```

## Setup

```ts
import { H3, serve } from 'h3'
import { createAuthKit } from 'authkit-server'
import { authkitH3 } from 'authkit-h3'

// WORKOS_CLIENT_ID, WORKOS_API_KEY, WORKOS_REDIRECT_URI (http://localhost:3000/auth/callback), WORKOS_COOKIE_PASSWORD
const auth = authkitH3(createAuthKit({}, { afterSignInPath: '/dashboard' }))

const app = new H3()
  .mount('/auth', auth.routes) // /auth/sign-in, /auth/sign-up, /auth/callback, /auth/sign-out, /auth/session, /auth/refresh
  .use('/admin/**', auth.protect({ role: 'admin' }))
  .get('/api/me', async (event) => {
    const { user, organizationId, role } = await auth.requireAuth(event)
    return { user, organizationId, role }
  })

serve(app)
```

Set the callback URL as a redirect URI in the WorkOS dashboard, and `/auth/sign-in` as its sign-in endpoint. Sign out with a `POST` to `/auth/sign-out`. h3 sends the session cookies and renders a 401 or 403 on its own.

## API

| | |
| --- | --- |
| `auth.routes` | The sign-in routes, to mount with `app.mount('/auth', auth.routes)`. |
| `auth.protect(rule)` | Middleware for `true` (signed in), `'guest'` (signed out) or a requirement such as `{ role: 'admin' }`. Pages are redirected to sign-in, other requests get 401 or 403. |
| `auth.getAuth(event)` | The current user or `{ user: null }`. Refreshes expired tokens, once per request. |
| `auth.requireAuth(event, requirement?)` | The current user, or a 401 / 403. |

A requirement takes `role`, `permission`, `entitlement`, `featureFlag` and `organizationId`. Every other helper (`switchOrganization`, `signOut`, webhooks, hooks) is on the [`authkit-server`](../server) instance, which takes the h3 event as is.

Pass `{ signInPath }` as the second argument of `authkitH3` when the routes are mounted somewhere other than `/auth`.

## License

MIT
