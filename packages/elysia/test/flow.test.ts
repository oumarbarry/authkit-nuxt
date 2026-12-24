import { Elysia } from 'elysia'
import { flowSuite } from '../../server/test/flow-suite'
import { authkitElysia } from '../src'

flowSuite({
  elysia: (routes, authkit) => {
    const app = new Elysia().use(authkitElysia(authkit))
    for (const [path, handler] of Object.entries(routes)) {
      if (!path.startsWith('/auth/')) app.all(path, ({ authkit: auth }) => handler(auth.event))
    }
    return request => app.handle(request)
  },
})
