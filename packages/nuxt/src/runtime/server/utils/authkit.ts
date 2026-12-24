import { createAuthKit, fromRuntimeConfig, hooksFrom } from 'authkit-server'
import type { AuthKit, AuthKitEvent, AuthRequirement, SignInOptions } from 'authkit-server'
import { useRuntimeConfig, useServerHooks } from 'nuxt/server'

let instance: AuthKit | undefined

/**
 * The AuthKit instance behind every helper, configured from
 * `runtimeConfig.authkit` (`NUXT_AUTHKIT_*`, falling back to `WORKOS_*`).
 */
export function useAuthKit(): AuthKit {
  if (instance) return instance
  // ponytail: the authkit:* hooks are typed through the module's type template.
  const hooks = useServerHooks() as unknown as { callHook: (name: string, context: unknown) => unknown }
  const { authkit: config, public: { authkit: options } } = useRuntimeConfig()

  instance = createAuthKit(() => fromRuntimeConfig(config), {
    afterSignInPath: options.redirects.afterSignIn,
    afterSignOutPath: options.redirects.afterSignOut || undefined,
    errorPath: options.redirects.error || undefined,
    hooks: hooksFrom((name, context) => hooks.callHook(name, context)),
  })
  return instance
}

/** The current user. Refreshes expired tokens. Resolved once per request. */
export function getAuth(event: AuthKitEvent) {
  return useAuthKit().getAuth(event)
}

/** The current user, or a 401 (signed out) / 403 (requirement not met). */
export function requireAuth(event: AuthKitEvent, requirement?: AuthRequirement) {
  return useAuthKit().requireAuth(event, requirement)
}

/** A URL that starts a sign-in. Sets the PKCE cookie on the response: redirect to it. */
export function getSignInUrl(event: AuthKitEvent, options?: SignInOptions) {
  return useAuthKit().getSignInUrl(event, options)
}

/** A URL that starts a sign-up. Same caveat as `getSignInUrl`. */
export function getSignUpUrl(event: AuthKitEvent, options?: SignInOptions) {
  return useAuthKit().getSignUpUrl(event, options)
}

/** Scope the session to another organization of the user. */
export function switchOrganization(event: AuthKitEvent, organizationId: string) {
  return useAuthKit().switchOrganization(event, organizationId)
}

/** Fetch fresh tokens now, for example after changing the user's roles. */
export function refreshSession(event: AuthKitEvent) {
  return useAuthKit().refreshSession(event)
}

/** Clear the session and return the URL to send the browser to (WorkOS logout). */
export function signOut(event: AuthKitEvent, options?: { returnTo?: string }) {
  return useAuthKit().signOut(event, options)
}

/** Whether the user authenticated within the last `maxAgeSeconds` (for sensitive actions). */
export function checkRecentAuth(event: AuthKitEvent, maxAgeSeconds: number) {
  return useAuthKit().checkRecentAuth(event, maxAgeSeconds)
}

/** Verify a WorkOS webhook and return the typed event. */
export function readWebhookEvent(event: AuthKitEvent, options?: { secret?: string, tolerance?: number }) {
  return useAuthKit().readWebhookEvent(event, options)
}

/** The WorkOS Node client, for the management APIs (needs `apiKey`). */
export function useWorkOS() {
  return useAuthKit().getWorkOS()
}
