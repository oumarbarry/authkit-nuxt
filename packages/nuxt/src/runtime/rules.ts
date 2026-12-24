import { addRoute, createRouter, findAllRoutes } from 'rou3'
import type { AuthRule } from 'authkit-h3'

/**
 * The path as the router sees it: dot segments resolved, percent-escapes
 * decoded, slashes collapsed, and case-folded unless routing is case
 * sensitive. Rules are matched on this, so `/Dashboard` or `/%64ashboard`
 * cannot slip past a `/dashboard/**` rule while still rendering the page.
 */
export function normalizePath(path: string, sensitive: boolean): string {
  // Leading slashes collapsed first, or `//api/admin` would parse `api` as a host.
  let pathname = new URL(`/${path.replace(/^\/+/, '')}`, 'http://authkit.invalid').pathname
  try {
    pathname = decodeURI(pathname)
  }
  catch {
    // Keep a malformed escape as is: it matches nothing more than before.
  }
  pathname = pathname.replace(/\/{2,}/g, '/')
  if (pathname.length > 1 && pathname.endsWith('/')) pathname = pathname.slice(0, -1)
  return sensitive ? pathname : pathname.toLowerCase()
}

/** Match a path against `routeRules` `authkit` values. The most specific pattern wins. */
export function createRuleMatcher(rules: Record<string, AuthRule>, sensitive: boolean) {
  const router = createRouter<AuthRule>()
  for (const [pattern, rule] of Object.entries(rules)) {
    addRoute(router, '', sensitive ? pattern : pattern.toLowerCase(), rule)
  }
  return (path: string): AuthRule | undefined => findAllRoutes(router, '', normalizePath(path, sensitive)).at(-1)?.data
}
