# authkit-elysia

[WorkOS AuthKit](https://workos.com/docs/authkit) for [Elysia](https://elysiajs.com): sign-in routes, encrypted session cookies with automatic refresh, organizations, roles and permissions.

```bash
bun add authkit-elysia authkit-server @workos-inc/node
```

## Setup

```ts
import { Elysia } from 'elysia'
import { createAuthKit } from 'authkit-server'
import { authkitElysia } from 'authkit-elysia'

// WORKOS_CLIENT_ID, WORKOS_API_KEY, WORKOS_REDIRECT_URI (http://localhost:3000/auth/callback), WORKOS_COOKIE_PASSWORD
const app = new Elysia()
  .use(authkitElysia(createAuthKit({}, { afterSignInPath: '/dashboard' })))
  .get('/admin', () => 'admin', {
    beforeHandle: ({ authkit }) => authkit.protect({ role: 'admin' }),
  })
  .get('/api/me', async ({ authkit }) => (await authkit.requireAuth()).user)
  .listen(3000)
```

The plugin mounts `/auth/sign-in`, `/auth/sign-up`, `/auth/callback`, `/auth/sign-out`, `/auth/session` and `/auth/refresh`. Set the callback URL as a redirect URI in the WorkOS dashboard, and `/auth/sign-in` as its sign-in endpoint. Sign out with a `POST` to `/auth/sign-out`.

It also sends the cookies AuthKit set during each request, error responses included, and keeps the status and headers your handlers set.

## Context

| `authkit.` | |
| --- | --- |
| `getAuth()` | The current user or `{ user: null }`. Refreshes expired tokens, once per request. |
| `requireAuth(requirement?)` | The current user, or a 401 / 403. |
| `protect(rule)` | For `beforeHandle`: `true` (signed in), `'guest'` (signed out) or a requirement such as `{ role: 'admin' }`. Pages are redirected to sign-in, other requests get 401 or 403. |
| `event` | The AuthKit event of the request, for any other [`authkit-server`](../server) call. |

A requirement takes `role`, `permission`, `entitlement`, `featureFlag` and `organizationId`.

Options: `prefix` moves the routes (default `/auth`, `false` mounts none), `signInPath` changes where pages go to sign in.

## License

MIT
