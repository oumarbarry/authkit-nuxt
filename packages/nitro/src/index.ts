import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { defu } from 'defu'
import type { NitroModule } from 'nitro/types'
import { runtimeConfigDefaults } from 'authkit-server'
import type { AuthKitHookEvents, AuthKitRuntimeConfig, AuthRule } from 'authkit-server'
import { readAuthRules } from 'authkit-server/rules'

export interface AuthKitNitroRoutes {
  /** `GET`. Also the "Sign-in endpoint" (Initiate login URI) to set in the WorkOS dashboard. */
  signIn: string | false
  /** `GET`. Accepts `?invitation_token=` for invitation links. */
  signUp: string | false
  /** `GET`. Must match `redirectUri`. */
  callback: string | false
  /** `POST`. */
  signOut: string | false
  /** `GET`. The browser-safe session (no tokens). */
  session: string | false
  /** `POST` `{ organizationId? }`. Refresh, or switch organization. */
  refresh: string | false
  /** `GET` `{ accessToken, expiresAt }` for browser code. Off by default. */
  accessToken: string | false
}

export interface AuthKitNitroOptions {
  /** Paths of the routes the module adds. Set one to `false` to leave it out. */
  routes?: Partial<AuthKitNitroRoutes>
  redirects?: {
    /** After sign-in when the flow carried no return path, and for signed-in users on `'guest'` routes. Default `/`. */
    afterSignIn?: string
    /** After sign-out. Default: the sign-out redirect set in the WorkOS dashboard. */
    afterSignOut?: string
    /** Where sign-in errors go, with `?error=<code>`. Default: a 400 JSON response. */
    error?: string
  }
}

export interface ResolvedAuthKitNitroOptions {
  routes: AuthKitNitroRoutes
  redirects: { afterSignIn: string, afterSignOut?: string, error?: string }
  baseURL: string
}

const defaults: Omit<ResolvedAuthKitNitroOptions, 'baseURL'> = {
  routes: {
    signIn: '/auth/sign-in',
    signUp: '/auth/sign-up',
    callback: '/auth/callback',
    signOut: '/auth/sign-out',
    session: '/_authkit/session',
    refresh: '/_authkit/refresh',
    accessToken: false,
  },
  redirects: { afterSignIn: '/' },
}

// GET-only routes are registered for GET; the others take every method so the
// handler answers 405 with an Allow header.
const routeMethods = {
  signIn: 'GET',
  signUp: 'GET',
  callback: 'GET',
  signOut: undefined,
  session: 'GET',
  refresh: undefined,
  accessToken: 'GET',
} as const

// ponytail: built files in dist, sources when run from the repo (tests).
function runtime(name: string): string {
  const path = fileURLToPath(new URL(`./runtime/${name}`, import.meta.url))
  return existsSync(`${path}.mjs`) ? `${path}.mjs` : `${path}.ts`
}

/**
 * WorkOS AuthKit for Nitro 3: sign-in routes, sessions with automatic refresh,
 * and `authkit` route rules. Secrets come from `runtimeConfig.authkit`
 * (`NITRO_AUTHKIT_*`), falling back to `WORKOS_*`.
 */
export function authkit(input: AuthKitNitroOptions = {}): NitroModule {
  return {
    name: 'authkit-nitro',
    setup(nitro) {
      const options: ResolvedAuthKitNitroOptions = { ...defu(input, defaults) as typeof defaults, baseURL: nitro.options.baseURL }
      // Throws on a malformed rule: a typo would otherwise protect nothing.
      const rules = readAuthRules(nitro.options.routeRules ?? {}, 'authkit-nitro')

      nitro.options.runtimeConfig.authkit = defu(nitro.options.runtimeConfig.authkit as AuthKitRuntimeConfig | undefined, runtimeConfigDefaults)
      nitro.options.virtual['#authkit/config'] = `export const options = ${JSON.stringify(options)}\nexport const rules = ${JSON.stringify(rules)}\n`

      for (const [key, method] of Object.entries(routeMethods) as [keyof AuthKitNitroRoutes, 'GET' | undefined][]) {
        const route = options.routes[key]
        if (!route) continue
        nitro.options.virtual[`#authkit/routes/${key}`] = `export { ${key} as default } from ${JSON.stringify(runtime('routes'))}\n`
        nitro.options.handlers.push({ route, method, handler: `#authkit/routes/${key}` })
      }
      nitro.options.handlers.push({ route: '/**', middleware: true, handler: runtime('middleware') })
    },
  }
}

export default authkit()

declare module 'h3/rules' {
  interface RouteRuleConfig {
    /** `true`: signed-in users only. `'guest'`: signed-out only. An object adds role, permission, entitlement, feature flag or organization requirements. */
    authkit?: AuthRule
  }
}

declare module 'nitro/types' {
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type -- declaration merging
  interface NitroRuntimeHooks extends AuthKitHookEvents {}
}
