import { createEmulator } from '@workos/emulate'
import type { EmulatorSeedConfig } from '@workos/emulate'
import { H3 } from 'h3'
import { createApp, createRouter, defineEventHandler, toWebHandler } from 'h3-v1'
import { Hono } from 'hono'
import { Elysia } from 'elysia'
import { AuthKitHTTPError, createAuthKit, toEvent, withCookies } from '../src'
import type { AuthKitEvent, AuthKitOptions } from '../src'

export const ORIGIN = 'http://localhost:3000'
export const CLIENT_ID = 'client_test_authkit'
export const COOKIE_PASSWORD = 'test-password-that-is-at-least-32-characters-long'

export const seed: EmulatorSeedConfig = {
  users: [
    { id: 'user_alice', email: 'alice@acme.test', first_name: 'Alice', email_verified: true },
    { id: 'user_bob', email: 'bob@acme.test', first_name: 'Bob', email_verified: true },
  ],
  organizations: [
    { id: 'org_acme', name: 'Acme', memberships: [{ email: 'alice@acme.test', role: 'admin' }, { email: 'bob@acme.test', role: 'member' }] },
    { id: 'org_globex', name: 'Globex', memberships: [{ email: 'alice@acme.test', role: 'member' }] },
  ],
  roles: [
    { slug: 'admin', name: 'Admin', permissions: ['posts:write', 'posts:read'] },
    { slug: 'member', name: 'Member', permissions: ['posts:read'], is_default_role: true },
  ],
  permissions: [
    { slug: 'posts:read', name: 'Read posts' },
    { slug: 'posts:write', name: 'Write posts' },
  ],
}

export async function startEmulator(extra: Partial<EmulatorSeedConfig> = {}) {
  const emulator = await createEmulator({
    port: 0,
    seed: {
      ...seed,
      ...extra,
    },
  })
  const url = new URL(emulator.url)
  const config = {
    clientId: CLIENT_ID,
    apiKey: emulator.apiKey,
    redirectUri: `${ORIGIN}/auth/callback`,
    cookiePassword: COOKIE_PASSWORD,
    apiHostname: url.hostname,
    apiPort: Number(url.port),
    apiHttps: false,
  }
  return { emulator, config }
}

type Fetch = (request: Request) => Promise<Response>

/** The same routes on h3 v2 and on h3 v1, so every test runs on both. */
export function createApps(config: Parameters<typeof createAuthKit>[0], options?: AuthKitOptions) {
  const authkit = createAuthKit(config, options)
  const routes = {
    '/auth/sign-in': (e: AuthKitEvent) => authkit.handlers.signIn(e),
    '/auth/sign-up': (e: AuthKitEvent) => authkit.handlers.signUp(e),
    '/auth/callback': (e: AuthKitEvent) => authkit.handlers.callback(e),
    '/auth/sign-out': (e: AuthKitEvent) => authkit.handlers.signOut(e),
    '/session': (e: AuthKitEvent) => authkit.handlers.session(e),
    '/refresh': (e: AuthKitEvent) => authkit.handlers.refresh(e),
    '/token': (e: AuthKitEvent) => authkit.handlers.accessToken(e),
    '/me': async (e: AuthKitEvent) => {
      const auth = await authkit.requireAuth(e)
      return { id: auth.user.id, organizationId: auth.organizationId ?? null, role: auth.role ?? null }
    },
    '/admin': async (e: AuthKitEvent) => {
      await authkit.requireAuth(e, { role: 'admin' })
      return { ok: true }
    },
    '/twice': async (e: AuthKitEvent) => {
      const [a, b] = await Promise.all([authkit.getAuth(e), authkit.getAuth(e)])
      return { same: a === b, signedIn: !!a.user }
    },
  }

  const v2 = new H3()
  for (const [path, handler] of Object.entries(routes)) v2.all(path, event => handler(event as unknown as AuthKitEvent))

  const v1app = createApp()
  const router = createRouter()
  for (const [path, handler] of Object.entries(routes)) router.use(path, defineEventHandler(event => handler(event as unknown as AuthKitEvent)))
  v1app.use(router)
  const v1 = toWebHandler(v1app)

  const asResponse = (value: unknown) => value instanceof Response ? value : Response.json(value)
  const errorResponse = (error: unknown) => {
    if (error instanceof AuthKitHTTPError) return Response.json(error.toJSON(), { status: error.status })
    throw error
  }

  const hono = new Hono()
  hono.use(async (c, next) => {
    await next()
    c.res = withCookies(c.req.raw, c.res)
  })
  hono.onError(errorResponse)
  for (const [path, handler] of Object.entries(routes)) hono.all(path, async c => asResponse(await handler(toEvent(c.req.raw))))

  const elysia = new Elysia()
    .onError(({ request, error }) => withCookies(request, errorResponse(error)))
    .mapResponse(({ request, responseValue }) => withCookies(request, asResponse(responseValue)))
  for (const [path, handler] of Object.entries(routes)) elysia.all(path, ({ request }) => handler(toEvent(request)))

  return {
    authkit,
    apps: {
      'h3 v2': (request: Request) => Promise.resolve(v2.fetch(request)),
      'h3 v1': (request: Request) => v1(request),
      'hono': (request: Request) => Promise.resolve(hono.fetch(request)),
      'elysia': (request: Request) => elysia.handle(request),
    } satisfies Record<string, Fetch>,
  }
}

/** A browser stand-in: keeps cookies and sends them back. */
export class Browser {
  cookies = new Map<string, string>()

  constructor(private app: Fetch) {}

  cookieHeader(): string {
    return [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; ')
  }

  store(response: Response): void {
    for (const line of response.headers.getSetCookie()) {
      const [pair = '', ...attributes] = line.split(';')
      const index = pair.indexOf('=')
      const name = pair.slice(0, index).trim()
      const value = pair.slice(index + 1).trim()
      const expired = attributes.some((a) => {
        const [key = '', v = ''] = a.trim().split('=')
        return (key.toLowerCase() === 'max-age' && Number(v) <= 0) || (key.toLowerCase() === 'expires' && new Date(v).getTime() <= Date.now())
      })
      if (expired || value === '') this.cookies.delete(name)
      else this.cookies.set(name, value)
    }
  }

  async request(path: string, init: RequestInit = {}): Promise<Response> {
    const headers = new Headers(init.headers)
    if (this.cookies.size > 0) headers.set('cookie', this.cookieHeader())
    headers.set('host', new URL(ORIGIN).host)
    const response = await this.app(new Request(new URL(path, ORIGIN), { ...init, headers, redirect: 'manual' }))
    this.store(response)
    return response
  }

  /** Full AuthKit sign-in through the emulator. Returns the final redirect. */
  async signIn(query = 'login_hint=alice@acme.test'): Promise<Response> {
    const start = await this.request(`/auth/sign-in?${query}`)
    const authorize = start.headers.get('location')!
    const idp = await fetch(authorize, { redirect: 'manual' })
    const callback = new URL(idp.headers.get('location')!)
    return this.request(callback.pathname + callback.search)
  }
}
