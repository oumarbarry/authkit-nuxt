import { H3 } from 'h3'
import { flowSuite } from '../../server/test/flow-suite'
import type { AuthKitEvent } from 'authkit-server'
import { authkitH3 } from '../src'

flowSuite({
  'authkit-h3': (routes, authkit) => {
    const app = new H3().mount('/auth', authkitH3(authkit).routes)
    for (const [path, handler] of Object.entries(routes)) {
      if (!path.startsWith('/auth/')) app.all(path, event => handler(event as unknown as AuthKitEvent))
    }
    return request => Promise.resolve(app.fetch(request))
  },
})
