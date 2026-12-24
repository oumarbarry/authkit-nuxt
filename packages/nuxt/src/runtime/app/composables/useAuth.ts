import { has as meets } from 'authkit-server/rules'
import type { AuthRequirement, ClientSession } from 'authkit-server'
import { computed, readonly } from 'vue'
import { navigateTo, useRequestEvent, useRuntimeConfig, useState } from '#imports'
import type { AuthKitRequestContext } from '../../types'
import { request } from '../request'
import { clearAccessToken } from './useAccessToken'

export interface AuthSignInOptions {
  /** Same-origin path to come back to. Defaults to the current page. */
  returnTo?: string
  organizationId?: string
  loginHint?: string
  invitationToken?: string
  /** Skip the AuthKit page: go straight to a provider such as `GoogleOAuth`. */
  provider?: string
  /** Skip the AuthKit page: go straight to an SSO connection. */
  connectionId?: string
  domainHint?: string
}

/** `undefined` until known: with `ssr: false`, on prerendered and on cached pages, it loads in the browser. */
export const useAuthSession = () => useState<ClientSession | undefined>('authkit:session', () => undefined)

let pending: Promise<ClientSession> | undefined

/** Load the session from the server, once at a time. */
export async function fetchAuthSession(): Promise<ClientSession> {
  const session = useAuthSession()
  if (import.meta.server) {
    const event = useRequestEvent()
    // A prerendered or cached page is shared by every visitor: never put a
    // session in it. The browser loads its own after hydration.
    if (!event || import.meta.prerender || event.context.cache) return { user: null } as ClientSession
    const value = await (event.context as AuthKitRequestContext).authkitSession?.() ?? { user: null } as ClientSession
    session.value = value
    return value
  }
  const { routes } = useRuntimeConfig().public.authkit
  pending ??= request<ClientSession>(routes.session as string)
    .then(value => (session.value = value))
    .finally(() => (pending = undefined))
  return pending
}

function signInUrl(path: string, options: AuthSignInOptions): string {
  const query = new URLSearchParams()
  const returnTo = options.returnTo ?? (import.meta.client ? location.pathname + location.search : undefined)
  for (const [key, value] of Object.entries({ ...options, returnTo })) {
    if (typeof value === 'string' && value) query.set(key, value)
  }
  const search = query.toString()
  return search ? `${path}?${search}` : path
}

/** Submit a same-origin POST as a real navigation, so the browser follows the 303 to WorkOS. */
function postNavigation(action: string): void {
  const form = document.createElement('form')
  form.method = 'POST'
  form.action = action
  form.style.display = 'none'
  document.body.append(form)
  form.submit()
}

export function useAuth() {
  const session = useAuthSession()
  const { routes } = useRuntimeConfig().public.authkit

  const signedIn = computed(() => (session.value?.user ? session.value : null))

  return {
    /** The whole browser session. `undefined` while it loads. */
    session: readonly(session),
    user: computed(() => session.value?.user ?? null),
    loggedIn: computed(() => !!session.value?.user),
    /** `true` once the session is known. */
    ready: computed(() => session.value !== undefined),
    organizationId: computed(() => signedIn.value?.organizationId),
    role: computed(() => signedIn.value?.role),
    roles: computed(() => signedIn.value?.roles ?? []),
    permissions: computed(() => signedIn.value?.permissions ?? []),
    entitlements: computed(() => signedIn.value?.entitlements ?? []),
    featureFlags: computed(() => signedIn.value?.featureFlags ?? []),
    /** Set when an admin signed in as this user from the WorkOS dashboard. */
    impersonator: computed(() => signedIn.value?.impersonator),

    /** Whether the user meets a requirement. A UI hint only: enforce it on the server too. */
    has: (requirement: AuthRequirement) => !!session.value && meets(session.value, requirement),

    /** Reload the session from the server. */
    fetch: fetchAuthSession,

    signIn: (options: AuthSignInOptions = {}) => navigateTo(signInUrl(routes.signIn as string, options), { external: true }),
    signUp: (options: AuthSignInOptions = {}) => navigateTo(signInUrl(routes.signUp as string, options), { external: true }),

    /** End the session here and at WorkOS. Browser only. */
    signOut(options: { returnTo?: string } = {}): void {
      if (import.meta.server) throw new Error('[authkit] signOut() runs in the browser. On the server, use signOut(event) and redirect.')
      const action = options.returnTo ? `${routes.signOut}?${new URLSearchParams({ returnTo: options.returnTo })}` : routes.signOut as string
      postNavigation(action)
    },

    /** Scope the session to another organization of the user. Refetch your data afterwards. */
    async switchOrganization(organizationId: string): Promise<ClientSession> {
      session.value = await request<ClientSession>(routes.refresh as string, { method: 'POST', body: { organizationId } })
      clearAccessToken()
      return session.value
    },

    /** Get fresh tokens now, for example after the user's roles changed. */
    async refresh(): Promise<ClientSession> {
      session.value = await request<ClientSession>(routes.refresh as string, { method: 'POST' })
      clearAccessToken()
      return session.value
    },
  }
}
