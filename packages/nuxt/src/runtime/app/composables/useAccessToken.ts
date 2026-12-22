import { shallowRef } from 'vue'
import { useRuntimeConfig } from '#imports'
import { request } from '../request'

interface TokenResponse {
  accessToken: string | null
  expiresAt: number | null
}

// Module state, browser only: a token must never land in the SSR payload.
const token = shallowRef<string | null>(null)
let expiresAt = 0
let pending: Promise<string | null> | undefined

/** Forget the cached token, after a sign-out, a refresh or an organization switch. */
export function clearAccessToken(): void {
  token.value = null
  expiresAt = 0
}

/**
 * The WorkOS access token in the browser, for calling your own APIs with a
 * `Bearer` header. Needs `authkit: { clientAccessToken: true }`.
 */
export function useAccessToken() {
  const { routes, clientAccessToken } = useRuntimeConfig().public.authkit

  async function getAccessToken(options: { forceRefresh?: boolean } = {}): Promise<string | null> {
    if (import.meta.server) throw new Error('[authkit] useAccessToken() runs in the browser. On the server, use (await getAuth(event)).accessToken.')
    if (!clientAccessToken) throw new Error('[authkit] Set `authkit: { clientAccessToken: true }` in nuxt.config to use useAccessToken().')
    if (!options.forceRefresh && token.value && expiresAt - Date.now() > 60_000) return token.value
    pending ??= request<TokenResponse>(routes.accessToken as string)
      .then((response) => {
        token.value = response.accessToken
        expiresAt = response.expiresAt ?? 0
        return response.accessToken
      })
      .finally(() => (pending = undefined))
    return pending
  }

  return {
    /** The last token fetched. Prefer `getAccessToken()`, which renews it before it expires. */
    accessToken: token,
    getAccessToken,
  }
}
