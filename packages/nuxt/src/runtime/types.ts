import type { AuthKitHooks, AuthRule, ClientSession } from 'authkit-h3'

export type { AuthRule, AuthRequirement, ClientSession, SignedInAuth, Auth, AuthKitClaims, AuthKitSessionExtension } from 'authkit-h3'

export interface AuthKitRoutes {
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
  routes: AuthKitRoutes
  redirects: { afterSignIn: string, afterSignOut: string, error: string }
  clientAccessToken: boolean
  refreshOnFocus: boolean
}

type Awaitable<T> = T | Promise<T>
type HookContext<K extends keyof AuthKitHooks> = Parameters<NonNullable<AuthKitHooks[K]>>[0]

export interface AuthKitServerHooks {
  /** After a successful sign-in. Set `context.returnTo` to send the user elsewhere. */
  'authkit:signedIn': (context: HookContext<'signedIn'>) => Awaitable<void>
  'authkit:signInFailed': (context: HookContext<'signInFailed'>) => Awaitable<void>
  'authkit:refreshed': (context: HookContext<'refreshed'>) => Awaitable<void>
  'authkit:signedOut': (context: HookContext<'signedOut'>) => Awaitable<void>
  /** Shape what the browser receives: set or change fields on `context.session`. */
  'authkit:session': (context: HookContext<'session'>) => Awaitable<void>
  'authkit:error': (context: HookContext<'error'>) => Awaitable<void>
}

export interface AuthKitRequestContext {
  /** @internal */
  authkitSession?: () => Promise<ClientSession>
}

export interface AuthKitPageMeta {
  /** Same values as the `authkit` route rule. Takes precedence over it. */
  authkit?: AuthRule
}
