import { Hono } from 'hono'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { createAuthKit } from 'authkit-server'
import { Browser, startEmulator } from '../../server/test/helpers'
import { authkitHono } from '../src'

let ctx: Awaited<ReturnType<typeof startEmulator>>
beforeAll(async () => {
  ctx = await startEmulator()
})
afterAll(() => ctx?.emulator.close())

function browser() {
  const auth = authkitHono(createAuthKit(() => ctx.config, { afterSignInPath: '/home' }))
  const app = new Hono()
    .use(auth.middleware)
    .route('/auth', auth.routes)
    .use('/admin/*', auth.protect({ role: 'admin' }))
    .get('/admin/panel', c => c.text('panel'))
    .use('/login', auth.protect('guest'))
    .get('/login', c => c.text('login'))
    .get('/api/me', async c => c.json({ id: (await auth.requireAuth(c)).user.id }))
  return new Browser(request => Promise.resolve(app.fetch(request)))
}

const page = { headers: { accept: 'text/html' } }

it('sends signed-out pages to sign-in and answers 401 to other requests', async () => {
  const b = browser()
  const response = await b.request('/admin/panel?tab=1', page)
  expect(response.status).toBe(302)
  expect(response.headers.get('location')).toBe(`/auth/sign-in?returnTo=${encodeURIComponent('/admin/panel?tab=1')}`)
  expect((await b.request('/admin/panel')).status).toBe(401)
  expect((await b.request('/api/me')).status).toBe(401)
})

it('answers 403 when the role is missing and lets an admin through', async () => {
  const bob = browser()
  await bob.signIn('login_hint=bob@acme.test&organization_id=org_acme')
  expect((await bob.request('/admin/panel', page)).status).toBe(403)
  expect(await (await bob.request('/api/me')).json()).toEqual({ id: 'user_bob' })

  const alice = browser()
  await alice.signIn('login_hint=alice@acme.test&organization_id=org_acme')
  expect(await (await alice.request('/admin/panel', page)).text()).toBe('panel')
})

it('sends signed-in users away from guest pages', async () => {
  const b = browser()
  expect(await (await b.request('/login', page)).text()).toBe('login')
  const done = await b.signIn('login_hint=bob@acme.test')
  expect(done.status).toBe(302)
  const response = await b.request('/login', page)
  expect(response.status).toBe(302)
  expect(response.headers.get('location')).toBe('/home')
})
