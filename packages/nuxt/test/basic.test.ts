import { fileURLToPath } from 'node:url'
import { setTimeout as sleep } from 'node:timers/promises'
import { createEmulator } from '@workos/emulate'
import { setup, url } from '@nuxt/test-utils/e2e'
import { getRandomPort } from 'get-port-please'
import { afterAll, describe, expect, it } from 'vitest'

const TOKEN_TTL = 2

const emulator = await createEmulator({
  port: 0,
  seed: {
    users: [
      { id: 'user_alice', email: 'alice@acme.test', first_name: 'Alice', email_verified: true },
      { id: 'user_bob', email: 'bob@acme.test', first_name: 'Bob', email_verified: true },
      { id: 'user_carol', email: 'carol@acme.test', first_name: 'Carol', email_verified: true, impersonator: { email: 'support@acme.test', reason: 'Debugging' } },
    ],
    organizations: [
      { id: 'org_acme', name: 'Acme', memberships: [{ email: 'alice@acme.test', role: 'admin' }, { email: 'bob@acme.test', role: 'member' }, { email: 'carol@acme.test', role: 'member' }] },
      { id: 'org_globex', name: 'Globex', memberships: [{ email: 'alice@acme.test', role: 'member' }] },
    ],
    roles: [
      { slug: 'admin', name: 'Admin', permissions: ['posts:write', 'posts:read'] },
      { slug: 'member', name: 'Member', permissions: ['posts:read'], is_default_role: true },
    ],
    permissions: [{ slug: 'posts:read', name: 'Read posts' }, { slug: 'posts:write', name: 'Write posts' }],
    sessionSettings: { access_token_ttl_seconds: TOKEN_TTL },
  },
})
afterAll(() => emulator.close())

const port = await getRandomPort('localhost')
const emulatorURL = new URL(emulator.url)

await setup({
  rootDir: fileURLToPath(new URL('./fixtures/basic', import.meta.url)),
  port,
  env: {
    NUXT_AUTHKIT_CLIENT_ID: 'client_test_authkit',
    NUXT_AUTHKIT_API_KEY: emulator.apiKey,
    NUXT_AUTHKIT_REDIRECT_URI: `http://localhost:${port}/auth/callback`,
    NUXT_AUTHKIT_COOKIE_PASSWORD: 'test-password-that-is-at-least-32-characters-long',
    NUXT_AUTHKIT_API_HOSTNAME: emulatorURL.hostname,
    NUXT_AUTHKIT_API_PORT: emulatorURL.port,
    NUXT_AUTHKIT_API_HTTPS: 'false',
  },
})

const HTML = { accept: 'text/html' }

class Browser {
  cookies = new Map<string, string>()

  async get(path: string, init: RequestInit = {}) {
    const headers = new Headers(init.headers)
    if (this.cookies.size) headers.set('cookie', [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; '))
    const response = await fetch(url(path), { ...init, headers, redirect: 'manual' })
    for (const line of response.headers.getSetCookie()) {
      const [pair = ''] = line.split(';')
      const name = pair.slice(0, pair.indexOf('='))
      const value = pair.slice(pair.indexOf('=') + 1)
      if (!value || /max-age=0/i.test(line)) this.cookies.delete(name)
      else this.cookies.set(name, value)
    }
    return response
  }

  async signIn(query: string) {
    const start = await this.get(`/auth/sign-in?${query}`)
    const idp = await fetch(start.headers.get('location')!, { redirect: 'manual' })
    const callback = new URL(idp.headers.get('location')!)
    return this.get(callback.pathname + callback.search)
  }
}

const ALICE = 'login_hint=alice@acme.test&organization_id=org_acme'
const BOB = 'login_hint=bob@acme.test'

describe('signed out', () => {
  it('renders public pages without touching cookies', async () => {
    const response = await new Browser().get('/', { headers: HTML })
    expect(await response.text()).toContain('signed out')
    expect(response.headers.getSetCookie()).toEqual([])
  })

  it('sends protected pages to sign-in with a return path', async () => {
    const response = await new Browser().get('/account?tab=1', { headers: HTML })
    expect(response.status).toBe(302)
    expect(response.headers.get('location')).toBe(`/auth/sign-in?returnTo=${encodeURIComponent('/account?tab=1')}`)
  })

  it('protects pages declared with definePageMeta', async () => {
    const response = await new Browser().get('/members', { headers: HTML })
    expect(response.status).toBe(302)
    expect(response.headers.get('location')).toMatch(/^\/auth\/sign-in\?returnTo=%2Fmembers/)
  })

  it('answers API routes with 401, not a redirect', async () => {
    const response = await new Browser().get('/api/me')
    expect(response.status).toBe(401)
    expect((await new Browser().get('/api/admin/stats')).status).toBe(401)
  })

  it('checks the rule before a redirect or proxy route rule on the same path', async () => {
    expect((await new Browser().get('/moved')).status).toBe(401)
  })

  it.each(['/ACCOUNT', '/%61ccount', '/account/', '//account'])('cannot slip past the rule with %s', async (path) => {
    const response = await new Browser().get(path, { headers: HTML })
    if (response.status === 302) expect(response.headers.get('location')).toMatch(/^\/auth\/sign-in/)
    // Nuxt 4.6.0 reads `//account` as `/` and renders the home page: fine, as long as it is not the protected one.
    else if (response.status === 200) expect(await response.text()).not.toContain('id="account"')
    else expect(response.status).toBe(404)
  })
})

describe('signed in', () => {
  it('renders the session during SSR without leaking tokens', async () => {
    const browser = new Browser()
    const done = await browser.signIn(`${ALICE}&returnTo=/account`)
    expect(done.headers.get('location')).toBe('/account')

    const response = await browser.get('/account', { headers: HTML })
    const html = await response.text()
    expect(response.status).toBe(200)
    expect(html).toContain('alice@acme.test')
    expect(html).toContain('org_acme')
    expect(html).toContain('posts:write')
    expect(html).toContain('Hello Alice') // `authkit:session` hook
    expect(html).not.toMatch(/eyJ[\w-]+\.[\w-]+/)
    expect(html).not.toContain('refreshToken')
    expect(html).not.toContain('"claims"')
    expect(response.headers.get('cache-control')).toBe('private, no-store')
  })

  it('enforces roles on pages and API routes', async () => {
    const bob = new Browser()
    await bob.signIn(BOB)
    expect((await bob.get('/admin', { headers: HTML })).status).toBe(403)
    expect((await bob.get('/api/admin/stats')).status).toBe(403)
    expect((await bob.get('/members', { headers: HTML })).status).toBe(200)

    const alice = new Browser()
    await alice.signIn(ALICE)
    expect((await alice.get('/admin', { headers: HTML })).status).toBe(200)
    expect(await (await alice.get('/api/admin/stats')).json()).toEqual({ ok: true })
  })

  it('sends signed-in users away from guest pages', async () => {
    const browser = new Browser()
    await browser.signIn(BOB)
    const response = await browser.get('/login', { headers: HTML })
    expect(response.status).toBe(302)
    expect(response.headers.get('location')).toBe('/account')
  })

  it('never puts a user into a cached page', async () => {
    const browser = new Browser()
    await browser.signIn(ALICE)
    const html = await (await browser.get('/cached', { headers: HTML })).text()
    expect(html).toContain('signed out')
    expect(html).not.toContain('alice@acme.test')
    const again = await (await new Browser().get('/cached', { headers: HTML })).text()
    expect(again).not.toContain('alice@acme.test')
  })

  it('refreshes an expired token once for the page and its SSR fetches', async () => {
    const browser = new Browser()
    await browser.signIn(ALICE)
    await sleep(TOKEN_TTL * 1000 + 100)

    const response = await browser.get('/profile', { headers: HTML })
    expect(response.status).toBe(200)
    expect(await response.text()).toContain('user_alice')
    expect(response.headers.getSetCookie().filter(c => c.startsWith('wos-session='))).toHaveLength(1)
    expect((await browser.get('/api/me')).status).toBe(200)
  })

  it('serves the browser session and the access token', async () => {
    const browser = new Browser()
    await browser.signIn(BOB)
    const session = await (await browser.get('/_authkit/session')).json()
    expect(session).toMatchObject({ user: { email: 'bob@acme.test' }, organizationId: 'org_acme', role: 'member', greeting: 'Hello Bob' })
    expect(session.accessToken).toBeUndefined()
    const token = await (await browser.get('/_authkit/token')).json()
    expect(token.accessToken).toMatch(/^eyJ/)
  })

  it('switches organization', async () => {
    const browser = new Browser()
    await browser.signIn(ALICE)
    const response = await browser.get('/_authkit/refresh', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' },
      body: JSON.stringify({ organizationId: 'org_globex' }),
    })
    expect(await response.json()).toMatchObject({ organizationId: 'org_globex', role: 'member' })
    expect(await (await browser.get('/api/me')).json()).toMatchObject({ organizationId: 'org_globex' })
  })

  it('treats a tampered cookie as signed out', async () => {
    const browser = new Browser()
    await browser.signIn(BOB)
    browser.cookies.set('wos-session', `${browser.cookies.get('wos-session')!.slice(0, -3)}xyz`)
    const html = await (await browser.get('/', { headers: HTML })).text()
    expect(html).toContain('signed out')
    expect(browser.cookies.has('wos-session')).toBe(false)
  })

  it('shows the impersonation banner only while impersonating', async () => {
    const carol = new Browser()
    await carol.signIn('login_hint=carol@acme.test')
    const html = await (await carol.get('/', { headers: HTML })).text()
    expect(html).toMatch(/You are impersonating <b[^>]*>carol@acme\.test<\/b>/)
    expect(html).toContain('action="/auth/sign-out"')

    const bob = new Browser()
    await bob.signIn(BOB)
    const plain = await (await bob.get('/', { headers: HTML })).text()
    expect(plain).not.toContain('impersonating')
    expect(plain).not.toContain('wi-root')
  })

  it('signs out at WorkOS', async () => {
    const browser = new Browser()
    await browser.signIn(BOB)
    const response = await browser.get('/auth/sign-out', { method: 'POST', headers: { 'sec-fetch-site': 'same-origin' } })
    expect(response.status).toBe(303)
    expect(response.headers.get('location')).toContain('/user_management/sessions/logout')
    expect(browser.cookies.has('wos-session')).toBe(false)
    expect((await browser.get('/api/me')).status).toBe(401)
  })
})
