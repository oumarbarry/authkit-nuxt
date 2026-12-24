# authkit-h3

[WorkOS AuthKit](https://workos.com/docs/authkit) for [h3](https://h3.dev) and [Nitro](https://nitro.build): sign-in routes, encrypted session cookies with automatic refresh, organizations, roles and permissions. Works with h3 v1 (Nitro 2), h3 v2 (Nitro 3) and any server built on the standard `Request` and `Response`, such as Hono or Elysia, and depends on none of them.

For Nuxt, use [`authkit-nuxt`](../nuxt), which is built on this package.

```bash
pnpm add authkit-h3 @workos-inc/node
```

## Setup

```ts
// server/utils/authkit.ts (Nitro) or anywhere in your app
import { createAuthKit } from 'authkit-h3'

export const authkit = createAuthKit({
  // Each value falls back to its WORKOS_* environment variable:
  // WORKOS_CLIENT_ID, WORKOS_API_KEY, WORKOS_REDIRECT_URI, WORKOS_COOKIE_PASSWORD
}, {
  afterSignInPath: '/dashboard',
})
```

Pass a function instead of an object to read the config on first use, for example from Nitro's `useRuntimeConfig()`.

Mount the routes. Each handler takes an event and returns a `Response`.

```ts
// h3 v2
import { H3 } from 'h3'

const app = new H3()
  .get('/auth/sign-in', authkit.handlers.signIn)
  .get('/auth/sign-up', authkit.handlers.signUp)
  .get('/auth/callback', authkit.handlers.callback)
  .post('/auth/sign-out', authkit.handlers.signOut)
```

```ts
// Nitro 2 / h3 v1: server/routes/auth/callback.get.ts
export default defineEventHandler(event => authkit.handlers.callback(event))
```

| Handler | Method | Does |
| --- | --- | --- |
| `signIn`, `signUp` | GET | Redirect to AuthKit. Query: `returnTo`, `organizationId`, `loginHint`, `invitationToken`, `provider`, `connectionId`, `domainHint`. |
| `callback` | GET | Finish sign-in, write the cookie, redirect to the return path. |
| `signOut` | POST | Clear the cookie, redirect to the WorkOS logout URL. Query: `returnTo`. |
| `session` | GET | The browser-safe session as JSON, without tokens. |
| `refresh` | POST | New tokens. Body `{ organizationId }` to switch organization. |
| `accessToken` | GET | `{ accessToken, expiresAt }` for browser code that calls your APIs. Mount only if you need it. |

## Reading the session

```ts
app.get('/api/me', async (event) => {
  const { user, organizationId, role, permissions } = await authkit.requireAuth(event)
  return { user, organizationId, role, permissions }
})

app.get('/api/admin/stats', async (event) => {
  await authkit.requireAuth(event, { role: 'admin' })
  // ...
})
```

| Method | Returns |
| --- | --- |
| `getAuth(event)` | `{ user, sessionId, organizationId, role, roles, permissions, entitlements, featureFlags, impersonator, claims, accessToken }`, or `{ user: null }`. Refreshes expired tokens, once per request. |
| `requireAuth(event, requirement?)` | The signed-in session, or throws an HTTP error: 401 signed out, 403 missing requirement. |
| `getSignInUrl(event, options?)`, `getSignUpUrl(event, options?)` | An AuthKit URL. |
| `refreshSession(event)`, `switchOrganization(event, organizationId)` | New tokens, written to the cookie. |
| `signOut(event, { returnTo? })` | Clears the cookie, returns the URL to redirect to. |
| `checkRecentAuth(auth, maxAgeSeconds)` | Whether the user signed in within that time. |
| `readWebhookEvent(event)` | A verified webhook event. Needs `WORKOS_WEBHOOK_SECRET`. |
| `getWorkOS()` | The `@workos-inc/node` client. |

A requirement takes `role`, `permission`, `entitlement`, `featureFlag` and `organizationId`, each a string or an array. Roles match if the user has any; the rest must all be present. The same check is exported as `has(auth, requirement)`.

## Hono, Elysia and other fetch servers

Outside h3, wrap the standard `Request` with `toEvent(request)`: the same request always gives the same event. Then pass every response through `withCookies(request, response)`, so a refreshed or cleared session reaches the browser, error responses included.

```ts
// Hono
import { Hono } from 'hono'
import { AuthKitHTTPError, toEvent, withCookies } from 'authkit-h3'

const app = new Hono()
  .use(async (c, next) => {
    await next()
    c.res = withCookies(c.req.raw, c.res)
  })
  .get('/auth/sign-in', c => authkit.handlers.signIn(toEvent(c.req.raw)))
  .get('/auth/callback', c => authkit.handlers.callback(toEvent(c.req.raw)))
  .post('/auth/sign-out', c => authkit.handlers.signOut(toEvent(c.req.raw)))
  .get('/api/me', async c => c.json((await authkit.requireAuth(toEvent(c.req.raw))).user))

app.onError((error, c) => error instanceof AuthKitHTTPError
  ? c.json(error.toJSON(), error.status as 401 | 403)
  : c.text('Internal Server Error', 500))
```

```ts
// Elysia
import { Elysia } from 'elysia'
import { AuthKitHTTPError, toEvent, withCookies } from 'authkit-h3'

const app = new Elysia()
  .onError(({ request, error }) => withCookies(request, error instanceof AuthKitHTTPError
    ? Response.json(error.toJSON(), { status: error.status })
    : new Response('Internal Server Error', { status: 500 })))
  .mapResponse(({ request, responseValue }) => withCookies(request,
    responseValue instanceof Response ? responseValue : Response.json(responseValue)))
  .get('/auth/sign-in', ({ request }) => authkit.handlers.signIn(toEvent(request)))
  .get('/auth/callback', ({ request }) => authkit.handlers.callback(toEvent(request)))
  .post('/auth/sign-out', ({ request }) => authkit.handlers.signOut(toEvent(request)))
  .get('/api/me', async ({ request }) => (await authkit.requireAuth(toEvent(request))).user)
```

Both run as a [Nitro 3 server entry](https://nitro.build/docs/server-entry) too. The test suite runs every sign-in, refresh and sign-out case on h3 v1, h3 v2, Hono and Elysia.

## Hooks

```ts
createAuthKit(config, {
  hooks: {
    async signedIn({ auth, returnTo }) {
      await upsertUser(auth.user)
      if (await needsOnboarding(auth.user)) return '/onboarding'
    },
    session({ session, auth }) {
      // Shape what the session handler returns. Sent to the browser: no secrets.
    },
    error({ error, transient }) {
      // WorkOS unreachable, or a session that could not be read.
    },
  },
  errorPath: '/sign-in-error', // receives ?error=<code>; default: a 400 JSON response
})
```

Also `signInFailed`, `refreshed` and `signedOut`.

## Behavior worth knowing

- The cookie is encrypted, `HttpOnly`, `SameSite=Lax`, and `Secure` when the redirect URI is HTTPS.
- If WorkOS cannot be reached during a refresh, the request is signed out but the cookie is kept, so the session comes back when WorkOS does. Revoked sessions and unreadable cookies are cleared.
- Concurrent requests with an expired token share one refresh.
- Return paths must be on the same site. Anything else falls back to `afterSignInPath`.
- `signOut`, `refresh` and `accessToken` refuse cross-site requests.

## Testing

[`@workos/emulate`](https://www.npmjs.com/package/@workos/emulate) runs a local WorkOS. Point the config at it with `apiHostname: 'localhost'`, `apiPort`, `apiHttps: false`. This package's own tests do this; see [`test/`](./test).

## License

MIT
