import { useServerHooks } from 'nuxt/server'

// A plain function is a server plugin on Nitro 2 and 3 alike.
export default () => {
  useServerHooks().hook('authkit:session', ({ session }) => {
    if (session.user) Object.assign(session, { greeting: `Hello ${session.user.firstName}` })
  })
}
