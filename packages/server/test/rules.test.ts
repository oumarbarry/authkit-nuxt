import { describe, expect, it } from 'vitest'
import { checkRecentAuth, evaluateRule, has, isTransientError, requirementError, safeReturnTo } from '../src'
import type { Auth } from '../src'
import { createRuleMatcher, readAuthRules } from '../src/rules'

const user = { id: 'user_1', email: 'a@b.c' } as never
const member = {
  user,
  role: 'member',
  roles: ['member', 'billing'],
  permissions: ['posts:read', 'posts:write'],
  entitlements: ['sso'],
  featureFlags: ['beta'],
  organizationId: 'org_1',
}

describe('has', () => {
  it('matches any listed role and every listed permission', () => {
    expect(has(member, { role: 'billing' })).toBe(true)
    expect(has(member, { role: ['admin', 'member'] })).toBe(true)
    expect(has(member, { role: 'admin' })).toBe(false)
    expect(has(member, { permission: ['posts:read', 'posts:write'] })).toBe(true)
    expect(has(member, { permission: ['posts:read', 'posts:delete'] })).toBe(false)
  })

  it('combines requirements with AND', () => {
    expect(has(member, { role: 'member', entitlement: 'sso', featureFlag: 'beta', organizationId: 'org_1' })).toBe(true)
    expect(has(member, { role: 'member', organizationId: 'org_2' })).toBe(false)
    expect(has(member, { featureFlag: 'gamma' })).toBe(false)
  })

  it('is false for signed-out users, even with an empty requirement', () => {
    expect(has({ user: null }, {})).toBe(false)
  })

  it.each([
    { roles: ['admin'] },
    { permissions: ['posts:write'] },
    { orgId: 'x' },
    { role: [] },
    { permission: '' },
    { role: [42] },
  ])('denies the malformed requirement %j instead of ignoring it', (requirement) => {
    expect(requirementError(requirement)).toBeTypeOf('string')
    expect(has(member, requirement as never)).toBe(false)
    expect(evaluateRule(member, requirement as never)).toBe('forbidden')
  })
})

describe('evaluateRule', () => {
  it('maps rules to outcomes', () => {
    expect(evaluateRule({ user: null }, undefined)).toBe('allow')
    expect(evaluateRule({ user: null }, false)).toBe('allow')
    expect(evaluateRule({ user: null }, true)).toBe('sign-in')
    expect(evaluateRule({ user: null }, { role: 'admin' })).toBe('sign-in')
    expect(evaluateRule(member, true)).toBe('allow')
    expect(evaluateRule(member, { role: 'admin' })).toBe('forbidden')
    expect(evaluateRule(member, 'guest')).toBe('signed-in')
    expect(evaluateRule({ user: null }, 'guest')).toBe('allow')
  })
})

describe('safeReturnTo', () => {
  it.each([
    ['/dashboard?tab=1#top', '/dashboard?tab=1#top'],
    ['/a/../b', '/b'],
  ])('keeps same-origin path %s', (input, expected) => {
    expect(safeReturnTo(input)).toBe(expected)
  })

  it.each([
    'https://evil.com',
    '//evil.com',
    '///evil.com',
    '/\\evil.com',
    '\\\\evil.com',
    '/\t/evil.com',
    '/\n/evil.com',
    '/.//evil.com',
    '/%2e//evil.com',
    '/a/..//evil.com',
    'javascript:alert(1)',
    'evil.com',
    '',
    undefined,
    42,
  ])('rejects %j', (input) => {
    expect(safeReturnTo(input)).toBe('/')
    expect(safeReturnTo(input, '/home')).toBe('/home')
  })
})

describe('checkRecentAuth', () => {
  const at = (authTime: unknown) => ({ ...member, sessionId: 's', accessToken: 't', claims: { auth_time: authTime } }) as unknown as Auth

  it('is stale past the window and fails closed without auth_time', () => {
    expect(checkRecentAuth(at(1000), 300, 1200).isStale).toBe(false)
    expect(checkRecentAuth(at(1000), 300, 1301).isStale).toBe(true)
    expect(checkRecentAuth(at(undefined), 300, 1000)).toEqual({ isStale: true, authenticatedAt: null })
    expect(checkRecentAuth({ user: null }, 300).isStale).toBe(true)
  })
})

describe('isTransientError', () => {
  const withStatus = (status: number) => Object.assign(new Error('x'), { status })

  it('keeps the session on outages and rate limits', () => {
    for (const status of [408, 429, 500, 502, 503, 504]) expect(isTransientError(withStatus(status))).toBe(true)
    expect(isTransientError(new TypeError('fetch failed'))).toBe(true)
    expect(isTransientError(new Error('refresh failed', { cause: new TypeError('fetch failed') }))).toBe(true)
    expect(isTransientError(Object.assign(new Error('jwks'), { code: 'ERR_JWKS_TIMEOUT' }))).toBe(true)
    expect(isTransientError(new DOMException('timed out', 'TimeoutError'))).toBe(true)
  })

  it('ends the session on everything else', () => {
    expect(isTransientError(withStatus(400))).toBe(false)
    expect(isTransientError(withStatus(401))).toBe(false)
    expect(isTransientError(new TypeError('Cannot read properties of undefined'))).toBe(false)
    expect(isTransientError(new Error('invalid_grant'))).toBe(false)
    expect(isTransientError('nope')).toBe(false)
  })
})

describe('createRuleMatcher', () => {
  it.each([
    ['/café/**', ['/café/x', '/caf%C3%A9/x', '/caf%c3%a9/x', '/CAF%C3%A9/x']],
    ['/caf%C3%A9/**', ['/café/x', '/caf%c3%a9/x']],
    ['/my page/**', ['/my page/x', '/my%20page/x']],
    ['/ÉTÉ/**', ['/été/x', '/%C3%89T%C3%89/x']],
  ])('matches %s whatever the spelling of the path', (pattern, paths) => {
    const match = createRuleMatcher({ [pattern]: true }, false)
    for (const path of paths) expect(match(path), path).toBe(true)
  })

  it('keeps rou3 optional params', () => {
    const match = createRuleMatcher({ '/users/:id?': true }, false)
    expect(match('/users')).toBe(true)
    expect(match('/users/1')).toBe(true)
  })
})

describe('readAuthRules', () => {
  it('fails on method-scoped keys instead of ignoring them', () => {
    expect(() => readAuthRules({ 'POST /api/**': { authkit: true } })).toThrow('method-scoped rules are not supported')
    expect(readAuthRules({ '/post/**': { authkit: true } })).toEqual({ '/post/**': true })
  })
})
