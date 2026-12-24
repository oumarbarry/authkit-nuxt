import type { AuthKitHookEvents, AuthRule, ClientSession } from 'authkit-server'

export type { AuthKitRuntimeConfig, AuthRule, AuthRequirement, ClientSession, SignedInAuth, Auth, AuthKitClaims, AuthKitSessionExtension } from 'authkit-server'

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

export interface AuthKitPublicRuntimeConfig {
  routes: AuthKitRoutes
  redirects: { afterSignIn: string, afterSignOut: string, error: string }
  clientAccessToken: boolean
  refreshOnFocus: boolean
}

export type AuthKitServerHooks = AuthKitHookEvents

export interface AuthKitRequestContext {
  /** @internal */
  authkitSession?: () => Promise<ClientSession>
}

export interface AuthKitPageMeta {
  /** Same values as the `authkit` route rule. Takes precedence over it. */
  authkit?: AuthRule
}
