# authkit-nuxt

[WorkOS AuthKit](https://workos.com/docs/authkit) for Nuxt. Sign-in, sessions, organizations, roles and permissions, with the session available during server rendering and the tokens kept on the server.

```ts
// nuxt.config.ts
export default defineNuxtConfig({
  modules: ['authkit-nuxt'],
  routeRules: {
    '/dashboard/**': { authkit: true },
    '/admin/**': { authkit: { role: 'admin' } },
  },
})
```

```vue
<script setup lang="ts">
const { user, organizationId, role, signIn, signOut } = useAuth()
</script>
```

```ts
// server/api/projects.get.ts
import { defineEventHandler } from 'nuxt/server'

export default defineEventHandler(async (event) => {
  const { user, organizationId } = await requireAuth(event, { permission: 'projects:read' })
  return listProjects(organizationId)
})
```

Built on [`@workos/authkit-session`](https://github.com/workos/authkit-session), the session layer WorkOS uses in its SvelteKit, Astro and TanStack Start libraries. The server side lives in [`authkit-server`](../h3), which also works on its own in Nitro and h3 apps.

## Setup

```bash
pnpm add authkit-nuxt
```

In the [WorkOS dashboard](https://dashboard.workos.com), under Redirects:

- add `http://localhost:3000/auth/callback` to the redirect URIs;
- set the sign-in endpoint to `http://localhost:3000/auth/sign-in`, so sign-ins that start at WorkOS (invitations, password resets) come back through your app;
- set the sign-out redirect if you want one other than your app's home.

Then set the environment:

```bash
NUXT_AUTHKIT_CLIENT_ID=client_...
NUXT_AUTHKIT_API_KEY=sk_test_...
NUXT_AUTHKIT_REDIRECT_URI=http://localhost:3000/auth/callback
# 32 characters or more. Generate one with: openssl rand -base64 32
NUXT_AUTHKIT_COOKIE_PASSWORD=...
```

The `WORKOS_*` names used by the other AuthKit libraries (`WORKOS_CLIENT_ID`, `WORKOS_API_KEY`, `WORKOS_REDIRECT_URI`, `WORKOS_COOKIE_PASSWORD`) work too.

To work without a WorkOS account, run the [WorkOS emulator](https://www.npmjs.com/package/@workos/emulate) and point the module at it with `NUXT_AUTHKIT_API_HOSTNAME=localhost`, `NUXT_AUTHKIT_API_PORT=4100` and `NUXT_AUTHKIT_API_HTTPS=false`. The [playground](../../playground) does this.

## Protecting pages and API routes

Add `authkit` to a route rule. The same rule applies to server requests, client-side navigation and API routes.

```ts
routeRules: {
  '/account/**': { authkit: true },                         // signed in
  '/login': { authkit: 'guest' },                           // signed out; others go to redirects.afterSignIn
  '/admin/**': { authkit: { role: 'admin' } },              // role in the current organization
  '/billing/**': { authkit: { permission: 'billing:manage' } },
  '/beta/**': { authkit: { featureFlag: 'beta' } },
  '/api/reports/**': { authkit: { entitlement: 'reports' } },
}
```

A requirement takes `role`, `permission`, `entitlement`, `featureFlag` and `organizationId`. Each accepts a string or an array. Roles match if the user has any of them; permissions, entitlements and flags must all be present.

A signed-out visitor is sent to sign-in and comes back to the page they asked for. API requests get a 401. A signed-in user who lacks the requirement gets a 403.

For a single page, `definePageMeta` takes the same values and wins over route rules:

```vue
<script setup lang="ts">
definePageMeta({ authkit: { permission: 'posts:write' } })
</script>
```

Rules declared with `defineRouteRules` inside a page are not read. Use `definePageMeta` or `nuxt.config`.

## In the app

### `useAuth()`

```ts
const {
  user,             // User | null
  loggedIn,         // boolean
  ready,            // false only while a client-only page loads the session
  organizationId,
  role, roles, permissions, entitlements, featureFlags,
  impersonator,     // set when someone from your team signed in as this user
  session,          // everything above, plus fields added by the authkit:session hook
  has,              // has({ role: 'admin' }), has({ permission: ['a', 'b'] })
  signIn,           // signIn({ returnTo, organizationId, loginHint, provider, connectionId, ... })
  signUp,
  signOut,          // signOut({ returnTo })
  switchOrganization,
  refresh,          // fetch fresh tokens, for example after changing roles
  fetch,            // reload the session from the server
} = useAuth()
```

Everything is reactive. `signIn` and `signUp` leave the app for AuthKit, so call them from an event handler, not during setup.

`signIn` options reach AuthKit as they are: `organizationId`, `loginHint`, `invitationToken`, `prompt`, `maxAge`, `provider` (`GoogleOAuth`, `MicrosoftOAuth`, `GitHubOAuth`, `AppleOAuth`, ...), `connectionId` and `domainHint` for SSO, `providerScopes`. Use them to build your own sign-in screen with a button per provider, or to send someone straight to their company's SSO.

`switchOrganization(id)` gets new tokens for another organization the user belongs to, so roles and permissions follow. It rejects when WorkOS refuses, for example when the user is not a member or the organization requires SSO.

### `useAccessToken()`

Off by default: the access token stays on the server. Turn it on to call your own APIs from the browser:

```ts
// nuxt.config.ts
authkit: { clientAccessToken: true }
```

```ts
const { getAccessToken } = useAccessToken()
await $fetch('https://api.example.com/things', {
  headers: { authorization: `Bearer ${await getAccessToken()}` },
})
```

The token is fetched on first use and renewed when it has less than a minute left.

### `<AuthKitImpersonation />`

A banner for when someone from your team is signed in as a user through the WorkOS dashboard, with a button to end the session. It renders nothing otherwise, and its code loads only when needed. Props: `side` (`'top'` or `'bottom'`), `returnTo`, `organizationName`. Colors follow `--workos-impersonation-*` CSS variables.

## On the server

These are auto-imported in `server/`:

| Function | Returns |
| --- | --- |
| `getAuth(event)` | The session: `{ user, organizationId, role, roles, permissions, entitlements, featureFlags, impersonator, sessionId, accessToken, claims }`, or `{ user: null }`. Refreshes expired tokens. |
| `requireAuth(event, requirement?)` | The signed-in session, or throws 401 / 403. |
| `getSignInUrl(event, options?)`, `getSignUpUrl(event, options?)` | An AuthKit URL, to redirect to yourself. |
| `switchOrganization(event, organizationId)`, `refreshSession(event)` | New tokens, written to the cookie. |
| `signOut(event, { returnTo? })` | Clears the cookie and returns the WorkOS logout URL to redirect to. |
| `checkRecentAuth(event, maxAgeSeconds)` | Whether the user signed in within that time. For sensitive actions. |
| `readWebhookEvent(event)` | A verified WorkOS webhook event. Needs `NUXT_AUTHKIT_WEBHOOK_SECRET`. |
| `useWorkOS()` | The `@workos-inc/node` client, for the management API. |

The session is read once per request, so calling `getAuth` from a route rule, a page and an API route costs one cookie decryption.

### Hooks

React to sign-in events or shape what the browser receives with server hooks, registered from a server plugin. A plain function works as a plugin on Nitro 2 and 3, so this file runs on Nuxt 4 and 5 unchanged:

```ts
// server/plugins/authkit.ts
import { useServerHooks } from 'nuxt/server'

export default () => {
  const hooks = useServerHooks()

  hooks.hook('authkit:signedIn', async ({ auth, authResponse }) => {
    await upsertUser(auth.user)
  })

  // Add fields to useAuth().session. Never put secrets here: it is sent to the browser.
  hooks.hook('authkit:session', async ({ session, auth }) => {
    if (auth.user) session.plan = await getPlan(auth.organizationId)
  })
}
```

| Hook | When |
| --- | --- |
| `authkit:signedIn` | After the callback. Set `context.returnTo` to send the user elsewhere, for example to onboarding. |
| `authkit:signInFailed` | When the callback fails, with the error code. |
| `authkit:refreshed` | After new tokens were written. |
| `authkit:signedOut` | Before the cookie is cleared. |
| `authkit:session` | Before the session is sent to the browser. |
| `authkit:error` | When WorkOS could not be reached or a session could not be read. |

### Types

Declare your custom JWT claims and session fields once:

```ts
// types/authkit.d.ts
declare module 'authkit-server' {
  interface AuthKitClaims { tier?: 'free' | 'pro' }
  interface AuthKitSessionExtension { plan?: string }
}
export {}
```

## Rendering modes

- **Server rendering** (default): the session is part of the first render. Only the browser-safe fields are sent, never the tokens. Pages rendered for a signed-in user get `Cache-Control: private, no-store`.
- **Client-only pages** (`ssr: false` route rule or a SPA build): the session loads from `/_authkit/session` before the route guard runs.
- **Cached and prerendered pages** (`swr`, `isr`, `prerender`): rendered signed out, so one user's page is never served to another. The browser loads its own session after hydration; use `ready` to avoid a flash.
- **Server only**: route rules and the server utilities work without any page. For a backend with no Nuxt app at all, use [`authkit-server`](../h3) directly.

Do not cache API routes that call `getAuth` or `requireAuth`.

## What happens when WorkOS is down

Expired tokens are refreshed on the next request. If WorkOS cannot be reached, the request is treated as signed out but the cookie is kept, so the user is signed in again once WorkOS answers. A session WorkOS has revoked, or a cookie that cannot be decrypted, is cleared.

## Options

```ts
authkit: {
  routes: {
    signIn: '/auth/sign-in',
    signUp: '/auth/sign-up',
    callback: '/auth/callback',
    signOut: '/auth/sign-out',     // POST only
    session: '/_authkit/session',
    refresh: '/_authkit/refresh',
    accessToken: '/_authkit/token', // only with clientAccessToken
  },
  redirects: {
    afterSignIn: '/',     // when sign-in started without a return path
    afterSignOut: undefined, // default: the sign-out redirect from the dashboard
    error: undefined,     // a page for sign-in errors, receives ?error=<code>; default: a 400 JSON response
  },
  clientAccessToken: false,
  refreshOnFocus: true,   // reload the session when the tab becomes visible again
}
```

Set any route to `false` to remove it and write your own with the server utilities.

Runtime variables, all optional except the first four: `NUXT_AUTHKIT_CLIENT_ID`, `NUXT_AUTHKIT_API_KEY`, `NUXT_AUTHKIT_REDIRECT_URI`, `NUXT_AUTHKIT_COOKIE_PASSWORD`, `NUXT_AUTHKIT_COOKIE_NAME` (default `wos-session`), `NUXT_AUTHKIT_COOKIE_DOMAIN`, `NUXT_AUTHKIT_COOKIE_SAME_SITE`, `NUXT_AUTHKIT_COOKIE_MAX_AGE`, `NUXT_AUTHKIT_WEBHOOK_SECRET`, `NUXT_AUTHKIT_API_HOSTNAME`, `NUXT_AUTHKIT_API_PORT`, `NUXT_AUTHKIT_API_HTTPS`.

## Security

- The session cookie is encrypted, `HttpOnly`, `Secure` on HTTPS and `SameSite=Lax`.
- Sign-in uses PKCE and a state bound to the browser that started it.
- Return paths must be on your own site: `//evil.com`, `/\evil.com` and absolute URLs fall back to `redirects.afterSignIn`.
- Sign-out, refresh and the token route refuse cross-site requests.
- Route rules match paths the way the router does, so `/ADMIN` or `/%61dmin` do not get around `/admin/**`.
- A rule with a typo, such as `{ roles: 'admin' }`, or an empty list fails the build instead of protecting nothing. In `requireAuth` and `has`, it denies.
- Do not put `prerender`, `isr` or a CDN cache rule on a protected path: a response served from a cache never reaches the server check.
- The server enforces route rules before anything renders. The check in the browser only spares a round trip: protect the data itself with `requireAuth` in your API routes.

## Requirements

Nuxt 4.6 or later, including the Nuxt 5 alpha on Nitro 3. CI runs the tests on Nuxt 4.6.0, the current Nuxt 4 and Nuxt 5. Node 22.12 or later (Nuxt 5 itself needs 22.22, 24.15 or 26).

The server code only uses `nuxt/server`, so it runs on Nitro 2, Nitro 3 and other server builders without the Nitro 2 compatibility layer. On Nuxt 5, server auto-imports of h3 utilities are off: import `defineEventHandler` from `nuxt/server` in your routes. This module's own utilities (`getAuth`, `requireAuth`, ...) stay auto-imported.

## License

MIT
