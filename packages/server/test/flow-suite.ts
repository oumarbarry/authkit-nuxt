import { setTimeout as sleep } from 'node:timers/promises'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { Browser, createTestApp, startEmulator } from './helpers'
import type { Framework } from './helpers'

const TOKEN_TTL = 2
const expire = () => sleep(TOKEN_TTL * 1000 + 100)

let ctx: Awaited<ReturnType<typeof startEmulator>>
beforeAll(async () => {
  ctx = await startEmulator({ sessionSettings: { access_token_ttl_seconds: TOKEN_TTL } })
})
afterAll(() => ctx?.emulator.close())

async function clearHooks() {
  const hooks = await (await fetch(`${ctx.emulator.url}/_emulate/hooks`)).json() as Array<{ id: string }>
  for (const hook of hooks) await fetch(`${ctx.emulator.url}/_emulate/hooks/${hook.id}`, { method: 'DELETE' })
}

async function failNext(method: string, path: string, status: number, count = 1) {
  await fetch(`${ctx.emulator.url}/_emulate/hooks`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ method, path, status, count, body: { message: 'forced', code: status === 400 ? 'invalid_grant' : 'server_error' } }),
  })
}

const ALICE = 'login_hint=alice@acme.test&organization_id=org_acme'
const BOB = 'login_hint=bob@acme.test'

/** Every sign-in, refresh and sign-out case, on each framework given. */
export function flowSuite(frameworks: Record<string, Framework>) {
  describe.each(Object.keys(frameworks))('%s', (version) => {
    const framework = frameworks[version]!
    function setup(options?: Parameters<typeof createTestApp>[2]) {
      const { app, authkit } = createTestApp(framework, () => ctx.config, options)
      return { authkit, browser: () => new Browser(app) }
    }

    describe('sign-in', () => {
      it('signs in, returns to the requested page and keeps tokens out of the browser session', async () => {
        const signedIn = vi.fn()
        const { browser } = setup({ hooks: { signedIn } })
        const b = browser()

        const done = await b.signIn(`${ALICE}&returnTo=${encodeURIComponent('/dashboard?tab=team')}`)
        expect(done.status).toBe(302)
        expect(done.headers.get('location')).toBe('/dashboard?tab=team')
        expect([...b.cookies.keys()]).toEqual(['wos-session'])
        expect(signedIn).toHaveBeenCalledOnce()

        const cookie = done.headers.getSetCookie().find(c => c.startsWith('wos-session='))!
        expect(cookie).toMatch(/HttpOnly/i)
        expect(cookie).toMatch(/SameSite=Lax/i)
        expect(cookie).toMatch(/Path=\//)

        expect(await (await b.request('/me')).json()).toEqual({ id: 'user_alice', organizationId: 'org_acme', role: 'admin' })

        const session = await (await b.request('/session')).json()
        expect(session.user.email).toBe('alice@acme.test')
        expect(session.permissions).toEqual(expect.arrayContaining(['posts:read', 'posts:write']))
        expect(session.accessToken).toBeUndefined()
        expect(session.claims).toBeUndefined()
        expect(JSON.stringify(session)).not.toMatch(/eyJ/)
      })

      it('lets a signedIn hook sign the user out again', async () => {
        const kit: { current?: ReturnType<typeof setup>['authkit'] } = {}
        const { authkit, browser } = setup({ hooks: {
          async signedIn({ event }) {
            await kit.current!.signOut(event)
          },
        } })
        kit.current = authkit
        const b = browser()
        await b.signIn(BOB)
        expect(b.cookies.has('wos-session')).toBe(false)
        expect((await b.request('/me')).status).toBe(401)
      })

      it('does not leave the user signed in when a signedIn hook throws', async () => {
        const { browser } = setup({ hooks: {
          signedIn() {
            throw new Error('not allowed')
          },
        } })
        const b = browser()
        const done = await b.signIn(BOB)
        expect(done.status).toBe(400)
        expect(b.cookies.has('wos-session')).toBe(false)
        expect((await b.request('/me')).status).toBe(401)
      })

      it.each(['//evil.com', 'https://evil.com', '/\\evil.com', '/%09/evil.com'])('never redirects off-site for returnTo=%s', async (returnTo) => {
        const b = setup().browser()
        const done = await b.signIn(`${BOB}&returnTo=${encodeURIComponent(returnTo)}`)
        const location = done.headers.get('location')!
        expect(location.startsWith('/')).toBe(true)
        expect(location.startsWith('//')).toBe(false)
        expect(new URL(location, 'http://localhost:3000').host).toBe('localhost:3000')
      })

      it('rejects a callback whose state does not match the verifier cookie', async () => {
        const b = setup().browser()
        const start = await b.request(`/auth/sign-in?${BOB}`)
        const idp = await fetch(start.headers.get('location')!, { redirect: 'manual' })
        const callback = new URL(idp.headers.get('location')!)
        callback.searchParams.set('state', 'forged')
        const response = await b.request(callback.pathname + callback.search)
        expect(response.status).toBe(400)
        // The verifier cookie name derives from the state, so a forged state finds no cookie.
        expect(await response.json()).toMatchObject({ error: 'pkce_cookie_missing' })
        expect(b.cookies.has('wos-session')).toBe(false)
      })

      it('rejects a callback without the verifier cookie (another browser)', async () => {
        const { browser } = setup()
        const start = await browser().request(`/auth/sign-in?${BOB}`)
        const idp = await fetch(start.headers.get('location')!, { redirect: 'manual' })
        const callback = new URL(idp.headers.get('location')!)
        const response = await browser().request(callback.pathname + callback.search)
        expect(await response.json()).toMatchObject({ error: 'pkce_cookie_missing' })
      })

      it('redirects callback errors to errorPath when set', async () => {
        const b = setup({ errorPath: '/login' }).browser()
        const response = await b.request('/auth/callback?error=access_denied&state=x')
        expect(response.status).toBe(302)
        expect(response.headers.get('location')).toBe('/login?error=access_denied')
      })

      it('keeps at most a few pending verifier cookies', async () => {
        const b = setup().browser()
        for (let i = 0; i < 10; i++) await b.request(`/auth/sign-in?${BOB}`)
        expect([...b.cookies.keys()].filter(name => name.startsWith('wos-auth-verifier')).length).toBeLessThanOrEqual(6)
      })

      it('forwards provider, connection and invitation options to WorkOS', async () => {
        const { authkit } = setup()
        const event = { context: {}, req: new Request('http://localhost:3000/'), res: { headers: new Headers() }, url: new URL('http://localhost:3000/') }
        const url = new URL(await authkit.getSignInUrl(event, { provider: 'GoogleOAuth', invitationToken: 'inv_1', providerScopes: ['a', 'b'] }))
        expect(url.searchParams.get('provider')).toBe('GoogleOAuth')
        expect(url.searchParams.get('invitation_token')).toBe('inv_1')
        expect(url.searchParams.getAll('provider_scopes')).toEqual(['a', 'b'])
        const sso = new URL(await authkit.getSignInUrl(event, { connectionId: 'conn_1' }))
        expect(sso.searchParams.get('connection_id')).toBe('conn_1')
        expect(sso.searchParams.has('provider')).toBe(false)
      })
    })

    describe('authorization', () => {
      it('answers 401 when signed out and 403 when a requirement is not met', async () => {
        const { browser } = setup()
        expect((await browser().request('/me')).status).toBe(401)
        const bob = browser()
        await bob.signIn(BOB)
        expect((await bob.request('/admin')).status).toBe(403)
        const alice = browser()
        await alice.signIn(ALICE)
        expect((await alice.request('/admin')).status).toBe(200)
      })

      it('resolves the session once per request', async () => {
        const b = setup().browser()
        await b.signIn(BOB)
        expect(await (await b.request('/twice')).json()).toEqual({ same: true, signedIn: true })
      })
    })

    describe('broken cookies', () => {
      it('treats a tampered cookie as signed out and clears it, without a 500', async () => {
        const error = vi.fn()
        const b = setup({ hooks: { error } }).browser()
        await b.signIn(BOB)
        const value = b.cookies.get('wos-session')!
        b.cookies.set('wos-session', value.slice(0, -4) + (value.endsWith('AAAA') ? 'BBBB' : 'AAAA'))

        const me = await b.request('/me')
        expect(me.status).toBe(401)
        expect(b.cookies.has('wos-session')).toBe(false)
        expect(error).toHaveBeenCalledWith(expect.objectContaining({ transient: false }))
      })

      it('ignores a cookie sealed with another password', async () => {
        const b = setup().browser()
        await b.signIn(BOB)
        const other = createTestApp(framework, () => ({ ...ctx.config, cookiePassword: 'another-password-that-is-32-chars-long!' })).app
        const stranger = new Browser(other)
        stranger.cookies = new Map(b.cookies)
        expect(await (await stranger.request('/session')).json()).toEqual({ user: null })
        expect(stranger.cookies.has('wos-session')).toBe(false)
      })
    })

    describe('refresh', () => {
      it('refreshes an expired access token, keeps the organization and writes the new cookie', async () => {
        const refreshed = vi.fn()
        const b = setup({ hooks: { refreshed } }).browser()
        await b.signIn(ALICE)
        const before = b.cookies.get('wos-session')
        await expire()

        const me = await b.request('/me')
        expect(me.status).toBe(200)
        expect(await me.json()).toMatchObject({ organizationId: 'org_acme', role: 'admin' })
        expect(b.cookies.get('wos-session')).not.toBe(before)
        expect(refreshed).toHaveBeenCalledOnce()
      })

      it('sends the refreshed cookie on a response with immutable headers', async () => {
        const b = setup().browser()
        await b.signIn(BOB)
        const before = b.cookies.get('wos-session')
        await expire()
        const response = await b.request('/immutable')
        expect(response.status).toBe(302)
        expect(b.cookies.get('wos-session')).toBeDefined()
        expect(b.cookies.get('wos-session')).not.toBe(before)
      })

      it('survives concurrent requests that all carry the same expired token', async () => {
        const b = setup().browser()
        await b.signIn(BOB)
        await expire()
        const responses = await Promise.all(Array.from({ length: 5 }, () => b.request('/me')))
        expect(responses.map(r => r.status)).toEqual([200, 200, 200, 200, 200])
      })

      it('still sends the refreshed cookie when the route then answers 403', async () => {
        const b = setup().browser()
        await b.signIn(BOB)
        await expire()
        const response = await b.request('/admin')
        expect(response.status).toBe(403)
        expect(response.headers.getSetCookie().some(c => c.startsWith('wos-session='))).toBe(true)
      })

      it('keeps the session when WorkOS is down, and recovers', async () => {
        const error = vi.fn()
        const b = setup({ hooks: { error } }).browser()
        await b.signIn(BOB)
        await expire()
        // The WorkOS SDK retries 5xx itself, so fail more often than it retries.
        await failNext('POST', '/user_management/authenticate', 503, 10)

        expect((await b.request('/me')).status).toBe(401)
        expect(b.cookies.has('wos-session')).toBe(true)
        expect(error).toHaveBeenCalledWith(expect.objectContaining({ transient: true }))

        await clearHooks()
        expect((await b.request('/me')).status).toBe(200)
      }, 30_000)

      it('ends the session when the refresh token is revoked', async () => {
        const { browser } = setup()
        const a = browser()
        await a.signIn(BOB)
        const copy = browser()
        copy.cookies = new Map(a.cookies)

        const out = await a.request('/auth/sign-out', { method: 'POST' })
        await fetch(out.headers.get('location')!, { redirect: 'manual' }) // WorkOS revokes the session
        await expire()

        expect((await copy.request('/me')).status).toBe(401)
        expect(copy.cookies.has('wos-session')).toBe(false)
      })

      it('switches organization', async () => {
        const b = setup().browser()
        await b.signIn(ALICE)
        const response = await b.request('/refresh', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' },
          body: JSON.stringify({ organizationId: 'org_globex' }),
        })
        expect(response.status).toBe(200)
        expect(await response.json()).toMatchObject({ organizationId: 'org_globex', role: 'member' })
        expect(await (await b.request('/me')).json()).toMatchObject({ organizationId: 'org_globex', role: 'member' })
      })

      it('refuses to switch to an organization the user is not a member of', async () => {
        const b = setup().browser()
        await b.signIn(BOB)
        const response = await b.request('/refresh', { method: 'POST', body: JSON.stringify({ organizationId: 'org_globex' }) })
        expect(response.status).toBe(400)
        expect(await (await b.request('/me')).json()).toMatchObject({ organizationId: 'org_acme' })
      })
    })

    describe('sign-out', () => {
      it('only accepts same-site POST', async () => {
        const b = setup().browser()
        await b.signIn(BOB)
        expect((await b.request('/auth/sign-out')).status).toBe(405)
        expect((await b.request('/auth/sign-out', { method: 'POST', headers: { 'sec-fetch-site': 'cross-site' } })).status).toBe(403)
        expect((await b.request('/auth/sign-out', { method: 'POST', headers: { origin: 'https://evil.com' } })).status).toBe(403)
        expect(b.cookies.has('wos-session')).toBe(true)
      })

      it('clears the cookie and sends the browser to the WorkOS logout URL', async () => {
        const signedOut = vi.fn()
        const b = setup({ hooks: { signedOut } }).browser()
        await b.signIn(BOB)
        const response = await b.request('/auth/sign-out?returnTo=/bye', { method: 'POST', headers: { 'sec-fetch-site': 'same-origin' } })
        expect(response.status).toBe(303)
        const location = new URL(response.headers.get('location')!)
        expect(location.pathname).toBe('/user_management/sessions/logout')
        expect(location.searchParams.get('session_id')).toMatch(/^session_/)
        expect(location.searchParams.get('return_to')).toBe('http://localhost:3000/bye')
        expect(b.cookies.has('wos-session')).toBe(false)
        expect(signedOut).toHaveBeenCalledOnce()
      })

      it.each(['//evil.com', '/.%2F%2Fevil.com', '/%2e//evil.com'])('keeps a signed-out browser on site for returnTo=%s', async (returnTo) => {
        const response = await setup().browser().request(`/auth/sign-out?returnTo=${returnTo}`, { method: 'POST' })
        expect(response.headers.get('location')).toBe('/')
      })
    })

    describe('access token endpoint', () => {
      it('returns the token and its expiry only to a signed-in, same-site caller', async () => {
        const b = setup().browser()
        expect(await (await b.request('/token')).json()).toEqual({ accessToken: null, expiresAt: null })
        await b.signIn(BOB)
        const body = await (await b.request('/token')).json()
        expect(body.accessToken).toMatch(/^eyJ/)
        expect(body.expiresAt).toBeGreaterThan(Date.now())
        expect((await b.request('/token', { headers: { 'sec-fetch-site': 'cross-site' } })).status).toBe(403)
      })
    })
  })
}
