# authkit-h3

[WorkOS AuthKit](https://workos.com/docs/authkit) for [h3](https://h3.dev) and [Nitro](https://nitro.build): sign-in routes, encrypted session cookies with automatic refresh, organizations, roles and permissions. Works with h3 v1 (Nitro 2) and h3 v2 (Nitro 3), and has no dependency on either.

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
