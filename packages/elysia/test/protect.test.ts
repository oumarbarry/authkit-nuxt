import { Elysia } from 'elysia'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { createAuthKit } from 'authkit-server'
import { Browser, startEmulator } from '../../server/test/helpers'
import { authkitElysia } from '../src'

let ctx: Awaited<ReturnType<typeof startEmulator>>
beforeAll(async () => {
  ctx = await startEmulator()
})
afterAll(() => ctx?.emulator.close())

function browser() {
  const app = new Elysia()
    .use(authkitElysia(createAuthKit(() => ctx.config, { afterSignInPath: '/home' })))
    .get('/admin/panel', () => 'panel', { beforeHandle: ({ authkit }) => authkit.protect({ role: 'admin' }) })
    .get('/login', () => 'login', { beforeHandle: ({ authkit }) => authkit.protect('guest') })
    .post('/api/posts', async ({ authkit, set }) => {
      const { user } = await authkit.requireAuth()
      set.status = 201
      return { author: user.id }
    })
  return new Browser(request => app.handle(request))
}

const page = { headers: { accept: 'text/html' } }

it('sends signed-out pages to sign-in and answers 401 to other requests', async () => {
  const b = browser()
  const response = await b.request('/admin/panel?tab=1', page)
  expect(response.status).toBe(302)
  expect(response.headers.get('location')).toBe(`/auth/sign-in?returnTo=${encodeURIComponent('/admin/panel?tab=1')}`)
  expect((await b.request('/admin/panel')).status).toBe(401)
  expect((await b.request('/api/posts', { method: 'POST' })).status).toBe(401)
})

it('answers 403 when the role is missing, lets an admin through, and keeps the status a handler sets', async () => {
  const bob = browser()
  await bob.signIn('login_hint=bob@acme.test')
  expect((await bob.request('/admin/panel', page)).status).toBe(403)
  const created = await bob.request('/api/posts', { method: 'POST' })
  expect(created.status).toBe(201)
  expect(await created.json()).toEqual({ author: 'user_bob' })

  const alice = browser()
  await alice.signIn('login_hint=alice@acme.test&organization_id=org_acme')
  expect(await (await alice.request('/admin/panel', page)).text()).toBe('panel')
})

it('sends signed-in users away from guest pages', async () => {
  const b = browser()
  expect(await (await b.request('/login', page)).text()).toBe('login')
  expect((await b.signIn('login_hint=bob@acme.test')).status).toBe(302)
  const response = await b.request('/login', page)
  expect(response.status).toBe(302)
  expect(response.headers.get('location')).toBe('/home')
})
