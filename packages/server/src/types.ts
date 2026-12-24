import type { AuthenticationResponse, BaseTokenClaims, Impersonator, User } from '@workos/authkit-session'
import type { AuthKitEvent } from './event'

/**
 * Extra claims your access tokens carry (from a WorkOS JWT template).
 * Augment it to type `auth.claims`:
 *
 * ```ts
 * declare module 'authkit-server' {
 *   interface AuthKitClaims { plan: 'free' | 'pro' }
 * }
 * ```
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface AuthKitClaims {}

/**
 * Fields you add to the browser session with the `session` hook. Augment it
 * to type them on the client.
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface AuthKitSessionExtension {}

type Awaitable<T> = T | Promise<T>

export type AccessTokenClaims = BaseTokenClaims & AuthKitClaims

export interface SignedInAuth {
  user: User
  sessionId: string
  organizationId?: string
  role?: string
  roles: string[]
  permissions: string[]
  entitlements: string[]
  featureFlags: string[]
  impersonator?: Impersonator
  claims: AccessTokenClaims
  /** Server only. Never serialized to the browser unless `clientAccessToken` is on. */
  accessToken: string
}

export interface SignedOutAuth {
  user: null
}

export type Auth = SignedInAuth | SignedOutAuth

/** What the browser receives: no tokens, no raw claims. */
export type ClientSession = (Omit<SignedInAuth, 'accessToken' | 'claims'> | SignedOutAuth) & AuthKitSessionExtension

/**
 * A requirement on the current user.
 * - `role`: the user has this role, or one of them when given a list.
 * - `permission`, `entitlement`, `featureFlag`: the user has every one listed.
 * - `organizationId`: the session is scoped to this organization.
 */
export interface AuthRequirement {
  role?: string | string[]
  permission?: string | string[]
  entitlement?: string | string[]
  featureFlag?: string | string[]
  organizationId?: string
}

/**
 * Route rule value. `true` needs a signed-in user, `'guest'` a signed-out one
 * (sign-in pages), an object adds requirements, `false` turns a parent rule off.
 */
export type AuthRule = boolean | 'guest' | AuthRequirement

export interface SignInOptions {
  /** Same-origin path to return to after sign-in. Anything else falls back to `/`. */
  returnTo?: string
  organizationId?: string
  loginHint?: string
  /** WorkOS invitation token, to accept an invitation during sign-up or sign-in. */
  invitationToken?: string
  prompt?: 'login' | 'none' | 'consent' | 'select_account'
  /** Force a fresh login when the last one is older than this many seconds (OIDC `max_age`). */
  maxAge?: number
  /** Skip the AuthKit page and go straight to a provider, e.g. `GoogleOAuth`. */
  provider?: string
  /** Skip the AuthKit page and go straight to an SSO connection. */
  connectionId?: string
  domainHint?: string
  providerScopes?: string[]
  /** Custom value returned to the `signedIn` hook. Max 2048 bytes. */
  state?: string
  /** Override the configured redirect URI for this flow. */
  redirectUri?: string
}

export interface AuthKitConfig {
  clientId: string
  /** Optional: without it AuthKit runs as a PKCE public client (sign-in only, no management API). */
  apiKey?: string
  /** Absolute callback URL registered in the WorkOS dashboard. */
  redirectUri: string
  /** At least 32 characters. Encrypts the session cookie. */
  cookiePassword: string
  cookieName?: string
  cookieDomain?: string
  cookieSameSite?: 'lax' | 'strict' | 'none'
  /** Seconds. Default 400 days: the tokens inside expire on their own. */
  cookieMaxAge?: number
  /** Expected `iss` claim(s) of access tokens. */
  issuer?: string | string[]
  /** For webhooks. */
  webhookSecret?: string
  apiHostname?: string
  apiPort?: number
  apiHttps?: boolean
}

export interface CallbackContext {
  event: AuthKitEvent
  auth: SignedInAuth
  authResponse: AuthenticationResponse
  returnTo: string
  state?: string
}

export interface AuthKitHooks {
  /** After a successful callback, before the redirect. Return a path to redirect elsewhere. */
  signedIn?: (context: CallbackContext) => Awaitable<string | undefined>
  /** After a sign-in failure, with the error code sent to the browser. */
  signInFailed?: (context: { event: AuthKitEvent, error: unknown, code: string }) => Awaitable<unknown>
  /** After tokens were refreshed and the new cookie written. */
  refreshed?: (context: { event: AuthKitEvent, auth: SignedInAuth }) => Awaitable<unknown>
  /** Before the session cookie is cleared on sign-out. */
  signedOut?: (context: { event: AuthKitEvent, auth: Auth }) => Awaitable<unknown>
  /** Shape what the browser receives. Mutate `session` or return a new object. */
  session?: (context: { event: AuthKitEvent, session: ClientSession, auth: Auth }) => Awaitable<ClientSession | undefined>
  /** Unexpected failures: refresh errors, broken cookies. The user is treated as signed out. */
  error?: (context: { event: AuthKitEvent, error: unknown, transient: boolean }) => Awaitable<unknown>
}

export interface AuthKitOptions {
  hooks?: AuthKitHooks
  /** Where the callback lands when the flow carried no return path. Default `/`. */
  afterSignInPath?: string
  /** Where sign-out lands when no `returnTo` is given. Default: the sign-out redirect set in the WorkOS dashboard. */
  afterSignOutPath?: string
  /** Where callback errors go, with `?error=<code>`. Default: a 400 JSON response. */
  errorPath?: string
}

type HookContext<K extends keyof AuthKitHooks> = Parameters<NonNullable<AuthKitHooks[K]>>[0]

/** The hooks as named events (`authkit:signedIn`...), for hook systems such as Nitro's. */
export interface AuthKitHookEvents {
  /** After a successful sign-in. Set `context.returnTo` to send the user elsewhere. */
  'authkit:signedIn': (context: HookContext<'signedIn'>) => Awaitable<void>
  'authkit:signInFailed': (context: HookContext<'signInFailed'>) => Awaitable<void>
  'authkit:refreshed': (context: HookContext<'refreshed'>) => Awaitable<void>
  'authkit:signedOut': (context: HookContext<'signedOut'>) => Awaitable<void>
  /** Shape what the browser receives: set or change fields on `context.session`. */
  'authkit:session': (context: HookContext<'session'>) => Awaitable<void>
  'authkit:error': (context: HookContext<'error'>) => Awaitable<void>
}

/**
 * The secrets as a Nitro `runtimeConfig` entry: every key present with an
 * empty default, so `NITRO_AUTHKIT_*` / `NUXT_AUTHKIT_*` can override it at
 * runtime. An empty value falls back to `WORKOS_*`.
 */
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
