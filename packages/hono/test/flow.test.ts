import { Hono } from 'hono'
import { flowSuite } from '../../server/test/flow-suite'
import { authkitHono } from '../src'

const asResponse = (value: unknown) => value instanceof Response ? value : Response.json(value)

flowSuite({
  hono: (routes, authkit) => {
    const auth = authkitHono(authkit)
    const app = new Hono().use(auth.middleware).route('/auth', auth.routes)
    for (const [path, handler] of Object.entries(routes)) {
      if (!path.startsWith('/auth/')) app.all(path, async c => asResponse(await handler(auth.event(c))))
    }
    return request => Promise.resolve(app.fetch(request))
  },
})
