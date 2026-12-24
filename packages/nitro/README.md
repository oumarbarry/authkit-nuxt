# authkit-nitro

[WorkOS AuthKit](https://workos.com/docs/authkit) for [Nitro 3](https://nitro.build): one module adds sign-in routes, encrypted session cookies with automatic refresh, organizations, and `authkit` route rules.

For Nuxt, use [`authkit-nuxt`](../nuxt). For Nitro 2, use [`authkit-server`](../server) directly.

```bash
pnpm add authkit-nitro @workos-inc/node
```

## Setup

```ts
// nitro.config.ts
import { defineConfig } from 'nitro'
import { authkit } from 'authkit-nitro'

export default defineConfig({
  modules: [authkit({ redirects: { afterSignIn: '/dashboard' } })],
  routeRules: {
    '/dashboard/**': { authkit: true },
    '/api/admin/**': { authkit: { role: 'admin' } },
    '/login': { authkit: 'guest' },
  },
})
```

`modules: ['authkit-nitro']` works too, with the defaults.

Secrets come from `NITRO_AUTHKIT_CLIENT_ID`, `NITRO_AUTHKIT_API_KEY`, `NITRO_AUTHKIT_REDIRECT_URI` and `NITRO_AUTHKIT_COOKIE_PASSWORD`, or from the matching `WORKOS_*` variables. Set the redirect URI (for example `http://localhost:3000/auth/callback`) in the WorkOS dashboard, and `/auth/sign-in` as its sign-in endpoint.

## Routes

| Route | Method | Does |
| --- | --- | --- |
| `/auth/sign-in`, `/auth/sign-up` | GET | Redirect to AuthKit. Query: `returnTo`, `organizationId`, `loginHint`. |
| `/auth/callback` | GET | Finish sign-in and write the cookie. |
| `/auth/sign-out` | POST | Clear the cookie and sign out of WorkOS. |
| `/_authkit/session` | GET | The browser-safe session as JSON, without tokens. |
| `/_authkit/refresh` | POST | New tokens. Body `{ organizationId }` to switch organization. |

Change a path, or turn a route off with `false`, through `routes`. `routes.accessToken` adds `GET` `{ accessToken, expiresAt }` for browser code.

## Route rules

`true` lets signed-in users through, `'guest'` only signed-out ones, and an object adds `role`, `permission`, `entitlement`, `featureFlag` or `organizationId` requirements. Pages are redirected to sign-in, other requests get 401 or 403. A malformed rule, such as `{ roles: 'admin' }`, fails the build.

## In your routes

```ts
// server/routes/api/me.ts
import { defineHandler } from 'nitro/h3'
import { requireAuth } from 'authkit-nitro/server'

export default defineHandler(async (event) => {
  const { user, organizationId, role, permissions } = await requireAuth(event)
  return { user, organizationId, role, permissions }
})
```

`authkit-nitro/server` also exports `getAuth`, `getSignInUrl`, `getSignUpUrl`, `switchOrganization`, `refreshSession`, `signOut`, `checkRecentAuth`, `readWebhookEvent`, `useWorkOS` and `useAuthKit`.

## Hooks

```ts
// server/plugins/authkit.ts
import { definePlugin } from 'nitro'

export default definePlugin((nitroApp) => {
  nitroApp.hooks.hook('authkit:signedIn', (context) => {
    if (!context.auth.organizationId) context.returnTo = '/onboarding'
  })
})
```

`authkit:signedIn`, `authkit:signInFailed`, `authkit:refreshed`, `authkit:signedOut`, `authkit:session` and `authkit:error`, as in [`authkit-nuxt`](../nuxt).

## License

MIT
