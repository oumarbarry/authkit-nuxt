import { useRequestFetch } from '#imports'

/** The app's `$fetch` (base URL, error handling), typed by the caller. Nuxt 5 no longer declares a global `$fetch`. */
export function request<T>(path: string, options?: { method?: 'POST', body?: Record<string, unknown> }): Promise<T> {
  return useRequestFetch()(path, options) as Promise<T>
}
