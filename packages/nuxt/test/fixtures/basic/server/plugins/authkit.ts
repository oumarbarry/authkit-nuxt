import { useServerHooks } from 'nuxt/server'

export default defineNitroPlugin(() => {
  useServerHooks().hook('authkit:session', ({ session }) => {
    if (session.user) Object.assign(session, { greeting: `Hello ${session.user.firstName}` })
  })
})
