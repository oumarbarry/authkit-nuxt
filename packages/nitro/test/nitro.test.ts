import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build, createNitro, prepare } from 'nitro/builder'
import type { NitroConfig } from 'nitro/types'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Browser, startEmulator } from '../../server/test/helpers'
import { authkit } from '../src'

const rootDir = fileURLToPath(new URL('./fixture', import.meta.url))

async function buildApp(config: NitroConfig) {
  const outDir = await mkdtemp(join(tmpdir(), 'authkit-nitro-'))
  const nitro = await createNitro({
    rootDir,
    serverDir: './server',
    preset: 'standard',
    dev: false,
    logLevel: 0,
    output: { dir: outDir },
    ...config,
  })
  try {
    await prepare(nitro)
    await build(nitro)
  }
  finally {
    await nitro.close()
  }
  const server = (await import(join(outDir, 'server/index.mjs'))).default as { fetch: (request: Request) => Promise<Response> }
  return { fetch: (request: Request) => Promise.resolve(server.fetch(request)), outDir }
}

let ctx: Awaited<ReturnType<typeof startEmulator>>
let app: Awaited<ReturnType<typeof buildApp>>
// Stands in for a backend that Nitro proxies to: it must stay behind the rule.
const backend = createServer((_, res) => res.end('secret'))

beforeAll(async () => {
  ctx = await startEmulator()
  await new Promise<void>(resolve => backend.listen(0, '127.0.0.1', resolve))
  const backendUrl = `http://127.0.0.1:${(backend.address() as AddressInfo).port}`
  app = await buildApp({
    modules: [authkit({ redirects: { afterSignIn: '/home' } })],
    runtimeConfig: { authkit: ctx.config },
    routeRules: {
      '/admin/**': { authkit: { role: 'admin' } },
      '/login': { authkit: 'guest' },
      '/proxied/**': { authkit: true, proxy: `${backendUrl}/**` },
      '/moved': { authkit: true, redirect: '/elsewhere' },
    },
  })
}, 120_000)
afterAll(async () => {
  ctx?.emulator.close()
  backend.close()
  if (app) await rm(app.outDir, { recursive: true, force: true })
})

const page = { headers: { accept: 'text/html' } }
const ALICE = 'login_hint=alice@acme.test&organization_id=org_acme'

describe('authkit-nitro', () => {
  it('signs in through the module routes and serves the session to server routes', async () => {
    const b = new Browser(app.fetch)
    const done = await b.signIn(`${ALICE}&returnTo=${encodeURIComponent('/dashboard')}`)
    expect(done.status).toBe(302)
    expect(done.headers.get('location')).toBe('/dashboard')
    expect(await (await b.request('/api/me')).json()).toEqual({ id: 'user_alice', organizationId: 'org_acme', role: 'admin' })
    const session = await (await b.request('/_authkit/session')).json()
    expect(session.user.email).toBe('alice@acme.test')
    expect(JSON.stringify(session)).not.toMatch(/eyJ/)
  })

  it('applies authkit route rules: sign-in redirect for pages, 401 for the rest, 403 without the role', async () => {
    const anonymous = new Browser(app.fetch)
    const redirect = await anonymous.request('/admin/panel?tab=1', page)
    expect(redirect.status).toBe(302)
    expect(redirect.headers.get('location')).toBe(`/auth/sign-in?returnTo=${encodeURIComponent('/admin/panel?tab=1')}`)
    expect((await anonymous.request('/admin/panel')).status).toBe(401)
    expect((await anonymous.request('/ADMIN/panel', page)).status).toBe(302)
    expect((await anonymous.request('/api/me')).status).toBe(401)

    const bob = new Browser(app.fetch)
    await bob.signIn('login_hint=bob@acme.test')
    expect((await bob.request('/admin/panel', page)).status).toBe(403)

    const alice = new Browser(app.fetch)
    await alice.signIn(ALICE)
    expect(await (await alice.request('/admin/panel', page)).text()).toBe('panel')
  })

  it('checks the rule before proxy and redirect route rules', async () => {
    const anonymous = new Browser(app.fetch)
    const proxied = await anonymous.request('/proxied/data')
    expect(proxied.status).toBe(401)
    expect(await proxied.text()).not.toContain('secret')
    expect((await anonymous.request('/moved')).status).toBe(401)

    const alice = new Browser(app.fetch)
    await alice.signIn(ALICE)
    expect(await (await alice.request('/proxied/data')).text()).toBe('secret')
  })

  it('sends signed-in users away from guest routes', async () => {
    const b = new Browser(app.fetch)
    expect(await (await b.request('/login', page)).text()).toBe('login')
    await b.signIn(ALICE)
    const response = await b.request('/login', page)
    expect(response.status).toBe(302)
    expect(response.headers.get('location')).toBe('/home')
  })

  it('runs authkit hooks registered in a Nitro plugin', async () => {
    const b = new Browser(app.fetch)
    const done = await b.signIn('login_hint=bob@acme.test')
    expect(done.headers.get('location')).toBe('/welcome')
  })

  it('signs out with a same-site POST', async () => {
    const b = new Browser(app.fetch)
    await b.signIn(ALICE)
    expect((await b.request('/auth/sign-out')).status).toBe(405)
    const out = await b.request('/auth/sign-out', { method: 'POST' })
    expect(out.status).toBe(303)
    expect(b.cookies.has('wos-session')).toBe(false)
    expect((await b.request('/api/me')).status).toBe(401)
  })

  it('fails the build on a malformed rule', async () => {
    await expect(buildApp({
      modules: [authkit()],
      routeRules: { '/admin/**': { authkit: { roles: 'admin' } as never } },
    })).rejects.toThrow(`[authkit-nitro] routeRules['/admin/**'].authkit: unknown key "roles"`)
  })
})
