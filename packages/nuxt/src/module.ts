import { createRequire } from 'node:module'
import { addComponent, addImports, addPlugin, addRouteMiddleware, addServerHandler, addServerImports, addServerTemplate, addTemplate, addTypeTemplate, createResolver, defineNuxtModule, useLogger } from '@nuxt/kit'
import { defu } from 'defu'
import type { AuthKitEvent, AuthRule } from 'authkit-h3'
import { requirementError } from 'authkit-h3/rules'
import type { AuthKitRoutes, AuthKitRuntimeConfig } from './runtime/types.js'

export interface ModuleOptions {
  /**
   * Paths of the routes the module adds. Set one to `false` to leave it out and
   * build your own with the server utilities.
   */
  routes: AuthKitRoutes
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
    name: 'authkit-nuxt',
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
    const logger = useLogger('authkit-nuxt')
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
    const collectRules = () => {
      const rules: Record<string, AuthRule> = {}
      for (const [pattern, rule] of Object.entries({ ...nuxt.options.nitro.routeRules, ...nuxt.options.routeRules })) {
        const value = (rule as { authkit?: AuthRule } | undefined)?.authkit
        if (value !== undefined) rules[pattern] = value
      }
      return rules
    }
    // nuxt.config is not type-checked at build time: stop on a rule that would protect nothing.
    nuxt.hook('modules:done', () => {
      for (const [pattern, rule] of Object.entries(collectRules())) {
        const error = rule === true || rule === false || rule === 'guest' ? null : requirementError(rule)
        if (error) throw new Error(`[authkit-nuxt] routeRules['${pattern}'].authkit: ${error}`)
      }
    })
    const rulesContents = () => [
      `export const rules = ${JSON.stringify(collectRules())}`,
      `export const sensitive = ${JSON.stringify(!!nuxt.options.router.options.sensitive)}`,
    ].join('\n')
    addTemplate({ filename: 'authkit/rules.mjs', getContents: rulesContents })
    addTemplate({
      filename: 'authkit/rules.d.mts',
      getContents: () => `import type { AuthRule } from '${runtime('types')}'\nexport declare const rules: Record<string, AuthRule>\nexport declare const sensitive: boolean\n`,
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

    // Types: runtime config, route rules, server hooks and page meta.
    const types = runtime('types')
    addTypeTemplate({
      filename: 'types/authkit-nuxt.d.ts',
      getContents: () => `import type { AuthKitPublicRuntimeConfig, AuthKitRequestContext, AuthKitRuntimeConfig, AuthKitServerHooks, AuthRule } from '${types}'

declare module 'nuxt/schema' {
  interface RuntimeConfig { authkit: AuthKitRuntimeConfig }
  interface PublicRuntimeConfig { authkit: AuthKitPublicRuntimeConfig }
  interface RouteRuleConfigExtensions {
    /** \`true\`: signed-in users only. \`'guest'\`: signed-out only. An object adds role, permission, entitlement, feature flag or organization requirements. */
    authkit?: AuthRule
  }
  interface NuxtServerHooks extends AuthKitServerHooks {}
  interface RequestEventContext extends AuthKitRequestContext {}
}

export {}
`,
    }, { nuxt: true, nitro: true, node: true, shared: true })
    addTypeTemplate({
      filename: 'types/authkit-nuxt-app.d.ts',
      getContents: () => `import type { AuthKitPageMeta } from '${types}'

declare module '#app' {
  interface PageMeta extends AuthKitPageMeta {}
}

export {}
`,
    }, { nuxt: true })

    // authkit-h3 is a dependency of this module, not of the app, so a strict
    // package manager (pnpm) hides it from the app's bundlers and type checker.
    // Point them at this module's copy.
    const require = createRequire(import.meta.url)
    nuxt.options.alias['authkit-h3/rules'] ??= require.resolve('authkit-h3/rules')
    nuxt.options.alias['authkit-h3'] ??= require.resolve('authkit-h3')
    nuxt.options.build.transpile.push('authkit-h3')

    if (nuxt.options.dev && options.routes.callback) {
      nuxt.hook('ready', () => {
        const redirectUri = (nuxt.options.runtimeConfig.authkit as AuthKitRuntimeConfig).redirectUri || process.env.NUXT_AUTHKIT_REDIRECT_URI || process.env.WORKOS_REDIRECT_URI
        if (!redirectUri) logger.warn(`Set NUXT_AUTHKIT_REDIRECT_URI (or WORKOS_REDIRECT_URI), for example http://localhost:3000${options.routes.callback}, and add it to the redirect URIs in the WorkOS dashboard.`)
      })
    }
  },
})

export type { AuthKitEvent }
export type * from './runtime/types.js'
