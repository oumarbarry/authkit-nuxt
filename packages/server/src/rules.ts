import { addRoute, createRouter, findAllRoutes } from 'rou3'
import type { Auth, AuthRequirement, AuthRule, SignedInAuth } from './types'

const list = (value: string | string[] | undefined): string[] =>
  value === undefined ? [] : Array.isArray(value) ? value : [value]

const requirementKeys = new Set(['role', 'permission', 'entitlement', 'featureFlag', 'organizationId'])

/**
 * Why a requirement is malformed, or `null` if it is fine. An unknown key such
 * as `roles` or an empty list would otherwise demand nothing and let every
 * signed-in user through.
 */
export function requirementError(requirement: unknown): string | null {
  if (typeof requirement !== 'object' || requirement === null || Array.isArray(requirement)) return 'must be an object'
  for (const [key, value] of Object.entries(requirement)) {
    if (!requirementKeys.has(key)) return `unknown key "${key}", expected one of ${[...requirementKeys].join(', ')}`
    const values: unknown[] = key === 'organizationId' || !Array.isArray(value) ? [value] : value
    if (values.length === 0 || values.some(v => typeof v !== 'string' || v === '')) return `"${key}" needs a non-empty string${key === 'organizationId' ? '' : ' or list of strings'}`
  }
  return null
}

/** Whether a signed-in user meets every requirement. Signed-out users never do, and a malformed requirement denies. */
export function has(auth: Pick<Auth, 'user'> & Partial<Omit<SignedInAuth, 'user'>>, requirement: AuthRequirement): boolean {
  if (!auth.user || requirementError(requirement)) return false
  const roles = new Set([...(auth.roles ?? []), ...(auth.role ? [auth.role] : [])])
  const wantedRoles = list(requirement.role)
  if (wantedRoles.length > 0 && !wantedRoles.some(role => roles.has(role))) return false
  if (!list(requirement.permission).every(p => auth.permissions?.includes(p))) return false
  if (!list(requirement.entitlement).every(e => auth.entitlements?.includes(e))) return false
  if (!list(requirement.featureFlag).every(f => auth.featureFlags?.includes(f))) return false
  if (requirement.organizationId !== undefined && auth.organizationId !== requirement.organizationId) return false
  return true
}

export type RuleOutcome = 'allow' | 'sign-in' | 'forbidden' | 'signed-in'

/** Decide what a route rule means for the current user. */
export function evaluateRule(auth: Pick<Auth, 'user'> & Partial<Omit<SignedInAuth, 'user'>>, rule: AuthRule | undefined | null): RuleOutcome {
  if (rule === undefined || rule === null || rule === false) return 'allow'
  if (rule === 'guest') return auth.user ? 'signed-in' : 'allow'
  if (!auth.user) return 'sign-in'
  if (rule === true) return 'allow'
  return has(auth, rule) ? 'allow' : 'forbidden'
}

/**
 * Keep return paths on this site. Only relative paths survive: absolute URLs,
 * protocol-relative `//host`, backslash tricks and control characters (which
 * URL parsers strip, turning `/\t/evil.com` into `//evil.com`) fall back.
 */
export function safeReturnTo(value: unknown, fallback = '/'): string {
  if (typeof value !== 'string' || value.length === 0) return fallback
  // eslint-disable-next-line no-control-regex
  if (/[\x00-\x1F\x7F]/.test(value)) return fallback
  if (!value.startsWith('/') || value.startsWith('//') || value.includes('\\')) return fallback
  const base = 'https://authkit.invalid'
  try {
    const url = new URL(value, base)
    // Dot segments can rebuild `//`: `/.//evil.com` parses to `//evil.com`.
    if (url.origin !== base || url.pathname.startsWith('//')) return fallback
    return url.pathname + url.search + url.hash
  }
  catch {
    return fallback
  }
}

/** Seconds since the user last actively authenticated, from the `auth_time` claim. Fails closed. */
export function checkRecentAuth(auth: Auth, maxAgeSeconds: number, nowSeconds = Math.floor(Date.now() / 1000)) {
  const authTime = auth.user ? auth.claims.auth_time : undefined
  if (typeof authTime !== 'number' || !Number.isFinite(authTime)) {
    return { isStale: true, authenticatedAt: null } as const
  }
  return { isStale: nowSeconds - authTime > maxAgeSeconds, authenticatedAt: new Date(authTime * 1000) } as const
}

/**
 * The path as the router sees it: dot segments resolved, percent-escapes
 * decoded, slashes collapsed, and case-folded unless routing is case
 * sensitive. Rules are matched on this, so `/Dashboard` or `/%64ashboard`
 * cannot slip past a `/dashboard/**` rule while still rendering the page.
 */
export function normalizePath(path: string, sensitive: boolean): string {
  // Leading slashes collapsed first, or `//api/admin` would parse `api` as a host.
  let pathname = decode(new URL(`/${path.replace(/^\/+/, '')}`, 'http://authkit.invalid').pathname)
  pathname = pathname.replace(/\/{2,}/g, '/')
  if (pathname.length > 1 && pathname.endsWith('/')) pathname = pathname.slice(0, -1)
  return sensitive ? pathname : pathname.toLowerCase()
}

function decode(text: string): string {
  try {
    return decodeURI(text)
  }
  catch {
    // Keep a malformed escape as is: it matches nothing more than before.
    return text
  }
}

// The characters rou3 percent-encodes in a pattern's literal text, encoded the
// same way, so a decoded request path compares equal to it.
// eslint-disable-next-line no-control-regex
const encodeLikeRou3 = (path: string) => path.replace(/[\x00-\x20"#<>?^`{}\x7F-\uFFFC]+/g, run => encodeURIComponent(run))

/** Match a path against `routeRules` `authkit` values. The most specific pattern wins. */
export function createRuleMatcher(rules: Record<string, AuthRule>, sensitive: boolean) {
  const router = createRouter<AuthRule>()
  for (const [pattern, rule] of Object.entries(rules)) {
    // Escapes decoded so `/caf%C3%A9/**` and `/café/**` mean the same; rou3 encodes the result.
    const literal = decode(pattern)
    addRoute(router, '', sensitive ? literal : literal.toLowerCase(), rule)
  }
  return (path: string): AuthRule | undefined => findAllRoutes(router, '', encodeLikeRou3(normalizePath(path, sensitive))).at(-1)?.data
}

/**
 * The `authkit` values of a route rules table, for build tools. Throws on a
 * malformed rule: config files are not type-checked at build time, and a typo
 * such as `{ roles: 'admin' }` would otherwise protect nothing.
 */
export function readAuthRules(routeRules: Record<string, unknown>, label = 'authkit'): Record<string, AuthRule> {
  const rules: Record<string, AuthRule> = {}
  for (const [pattern, routeRule] of Object.entries(routeRules)) {
    const rule = (routeRule as { authkit?: AuthRule } | undefined)?.authkit
    if (rule === undefined) continue
    // ponytail: method-scoped keys (`POST /api/**`) fail the build; support them if someone needs them.
    if (/^[A-Z]+\s+\//i.test(pattern)) throw new Error(`[${label}] routeRules['${pattern}'].authkit: method-scoped rules are not supported, use a path-only key`)
    const error = rule === true || rule === false || rule === 'guest' ? null : requirementError(rule)
    if (error) throw new Error(`[${label}] routeRules['${pattern}'].authkit: ${error}`)
    rules[pattern] = rule
  }
  return rules
}
