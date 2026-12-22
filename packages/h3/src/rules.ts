import type { Auth, AuthRequirement, AuthRule, SignedInAuth } from './types'

const list = (value: string | string[] | undefined): string[] =>
  value === undefined ? [] : Array.isArray(value) ? value : [value]

/** Whether a signed-in user meets every requirement. Signed-out users never do. */
export function has(auth: Pick<Auth, 'user'> & Partial<Omit<SignedInAuth, 'user'>>, requirement: AuthRequirement): boolean {
  if (!auth.user) return false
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
    if (url.origin !== base) return fallback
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
