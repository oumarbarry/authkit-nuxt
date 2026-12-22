import { addComponent, addImports, addPlugin, addRouteMiddleware, addServerHandler, addServerImports, addServerTemplate, addTemplate, createResolver, defineNuxtModule, useLogger } from '@nuxt/kit'
import { defu } from 'defu'
import type { AuthKitEvent, AuthKitHooks, AuthRule } from 'h3-authkit'

export interface ModuleOptions {
  /**
   * Paths of the routes the module adds. Set one to `false` to leave it out and
   * build your own with the server utilities.
   */
  routes: {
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
    /** `GET`. Only registered with `clientAccessToken: true`. */
    accessToken: string | false
  }
  redirects: {
    /** After sign-in when the flow carried no return path, and for signed-in users on `'guest'` routes. */
    afterSignIn: string
    /** After sign-out. Default: the sign-out redirect set in the WorkOS dashboard. */
    afterSignOut?: string
    /** Where sign-in errors go, with `?error=<code>`. Default: a 400 JSON response. */
    error?: string
  }
  /** Expose the access token to the browser through `useAccessToken()`. Off by default. */
  clientAccessToken: boolean
  /** Reload the session when the tab becomes visible again, to catch changes from other tabs. */
  refreshOnFocus: boolean
}

export default defineNuxtModule<ModuleOptions>({
  meta: {
    name: 'nuxt-authkit',
    configKey: 'authkit',
    compatibility: { nuxt: '>=4.6.0' },
  },
  defaults: {
    routes: {
      signIn: '/auth/sign-in',
      signUp: '/auth/sign-up',
      callback: '/auth/callback',
      signOut: '/auth/sign-out',
      session: '/_authkit/session',
      refresh: '/_authkit/refresh',
      accessToken: '/_authkit/token',
    },
    redirects: {
      afterSignIn: '/',
    },
    clientAccessToken: false,
    refreshOnFocus: true,
  },
  setup(options, nuxt) {
    const logger = useLogger('nuxt-authkit')
    const resolver = createResolver(import.meta.url)
    const runtime = (path: string) => resolver.resolve('./runtime', path)

    if (!options.clientAccessToken) options.routes.accessToken = false

    // Secrets: overridden at runtime by NUXT_AUTHKIT_* and, when left empty, read from WORKOS_*.
    nuxt.options.runtimeConfig.authkit = defu(nuxt.options.runtimeConfig.authkit, {
      clientId: '',
      apiKey: '',
      redirectUri: '',
      cookiePassword: '',
      cookieName: '',
      cookieDomain: '',
      cookieSameSite: '' as const,
      cookieMaxAge: 0,
      issuer: '',
      webhookSecret: '',
      apiHostname: '',
      apiPort: 0,
      apiHttps: '' as const,
    })
    nuxt.options.runtimeConfig.public.authkit = defu(nuxt.options.runtimeConfig.public.authkit, {
      routes: options.routes,
      redirects: { afterSignIn: options.redirects.afterSignIn, afterSignOut: options.redirects.afterSignOut ?? '', error: options.redirects.error ?? '' },
      clientAccessToken: options.clientAccessToken,
      refreshOnFocus: options.refreshOnFocus,
    })

    // `authkit` route rules, compiled into one table for the app and the server,
    // so a client navigation and a server request agree on what is protected.
    const rulesContents = () => {
      const rules: Record<string, AuthRule> = {}
      for (const [pattern, rule] of Object.entries({ ...nuxt.options.nitro.routeRules, ...nuxt.options.routeRules })) {
        const value = (rule as { authkit?: AuthRule } | undefined)?.authkit
        if (value !== undefined) rules[pattern] = value
      }
      return [
        `export const rules = ${JSON.stringify(rules)}`,
        `export const sensitive = ${JSON.stringify(!!nuxt.options.router.options.sensitive)}`,
      ].join('\n')
    }
    addTemplate({ filename: 'authkit/rules.mjs', getContents: rulesContents })
    addTemplate({
      filename: 'authkit/rules.d.mts',
      getContents: () => `import type { AuthRule } from 'h3-authkit'\nexport declare const rules: Record<string, AuthRule>\nexport declare const sensitive: boolean\n`,
    })
    addServerTemplate({ filename: '#authkit/rules', getContents: rulesContents })

    // Server
    const handlers = [
      ['signIn', 'sign-in', 'get'],
      ['signUp', 'sign-up', 'get'],
      ['callback', 'callback', 'get'],
      ['signOut', 'sign-out', undefined],
      ['session', 'session', 'get'],
      ['refresh', 'refresh', undefined],
      ['accessToken', 'access-token', 'get'],
    ] as const
    for (const [key, file, method] of handlers) {
      const route = options.routes[key]
      if (route) addServerHandler({ route, method, handler: { nuxt: runtime(`server/routes/${file}`) } })
    }
    addServerHandler({ middleware: true, handler: { nuxt: runtime('server/middleware/authkit') } })
    addServerImports([
      'useAuthKit',
      'useWorkOS',
      'getAuth',
      'requireAuth',
      'getSignInUrl',
      'getSignUpUrl',
      'switchOrganization',
      'refreshSession',
      'signOut',
      'checkRecentAuth',
      'readWebhookEvent',
    ].map(name => ({ name, from: runtime('server/utils/authkit') })))

    // App
    addPlugin(runtime('app/plugins/authkit'))
    addRouteMiddleware({ name: 'authkit', path: runtime('app/middleware/authkit'), global: true })
    addImports([
      { name: 'useAuth', from: runtime('app/composables/useAuth') },
      { name: 'useAccessToken', from: runtime('app/composables/useAccessToken') },
    ])
    addComponent({ name: 'AuthKitImpersonation', filePath: runtime('app/components/AuthKitImpersonation.vue') })

    // h3-authkit/rules is shared by both sides; keep the server package out of the client bundle.
    nuxt.options.build.transpile.push('h3-authkit')

    if (nuxt.options.dev && options.routes.callback) {
      nuxt.hook('ready', () => {
        const redirectUri = nuxt.options.runtimeConfig.authkit.redirectUri || process.env.NUXT_AUTHKIT_REDIRECT_URI || process.env.WORKOS_REDIRECT_URI
        if (!redirectUri) logger.warn(`Set NUXT_AUTHKIT_REDIRECT_URI (or WORKOS_REDIRECT_URI), for example http://localhost:3000${options.routes.callback}, and add it to the redirect URIs in the WorkOS dashboard.`)
      })
    }
  },
})

export interface AuthKitRuntimeConfig {
  clientId: string
  apiKey: string
  redirectUri: string
  cookiePassword: string
  cookieName: string
  cookieDomain: string
  cookieSameSite: '' | 'lax' | 'strict' | 'none'
  cookieMaxAge: number
  issuer: string
  webhookSecret: string
  apiHostname: string
  apiPort: number
  apiHttps: '' | boolean
}

export interface AuthKitPublicRuntimeConfig {
  routes: ModuleOptions['routes']
  redirects: { afterSignIn: string, afterSignOut: string, error: string }
  clientAccessToken: boolean
  refreshOnFocus: boolean
}

type Awaitable<T> = T | Promise<T>
type HookContext<K extends keyof AuthKitHooks> = Parameters<NonNullable<AuthKitHooks[K]>>[0]

declare module 'nuxt/schema' {
  interface RuntimeConfig {
    authkit: AuthKitRuntimeConfig
  }

  interface PublicRuntimeConfig {
    authkit: AuthKitPublicRuntimeConfig
  }

  interface RouteRuleConfigExtensions {
    /** `true`: signed-in users only. `'guest'`: signed-out only. An object adds role, permission, entitlement, flag or organization requirements. */
    authkit?: AuthRule
  }

  interface NuxtServerHooks {
    /** After a successful sign-in. Set `context.returnTo` to send the user elsewhere. */
    'authkit:signedIn': (context: HookContext<'signedIn'>) => Awaitable<void>
    'authkit:signInFailed': (context: HookContext<'signInFailed'>) => Awaitable<void>
    'authkit:refreshed': (context: HookContext<'refreshed'>) => Awaitable<void>
    'authkit:signedOut': (context: HookContext<'signedOut'>) => Awaitable<void>
    /** Shape what the browser receives: set or change fields on `context.session`. */
    'authkit:session': (context: HookContext<'session'>) => Awaitable<void>
    'authkit:error': (context: HookContext<'error'>) => Awaitable<void>
  }

  interface RequestEventContext {
    /** @internal */
    authkitSession?: () => Promise<import('h3-authkit').ClientSession>
  }
}

declare module '#app' {
  interface PageMeta {
    /** Same values as the `authkit` route rule. Takes precedence over it. */
    authkit?: AuthRule
  }
}

export type { AuthKitEvent }
