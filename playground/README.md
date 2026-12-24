# Playground

A Nuxt app using `authkit-nuxt`, wired to the WorkOS emulator. See the [root README](../README.md) to run it.

| Page | Shows |
| --- | --- |
| `/dashboard` | Route rule `authkit: true`, server-rendered session, organization switcher, `requireAuth` in `server/api/me.get.ts`. |
| `/admin` | Route rule with `role: 'admin'` on the page and on `/api/admin/**`. |
| `/spa` | `ssr: false`: the session loads in the browser. |
| `/cached` | `swr`: cached HTML without any session. |
| `/token` | `useAccessToken()`. |
| `/auth/error` | `redirects.error`: where a failed sign-in lands, with `?error=<code>`. |

To use a real WorkOS environment, put your dashboard values in `.env` and remove the `NUXT_AUTHKIT_API_*` lines. With the emulator, sign-out stops on a JSON page instead of redirecting back: the real WorkOS redirects.
