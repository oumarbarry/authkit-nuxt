import { definePlugin } from 'nitro'

export default definePlugin((nitroApp) => {
  nitroApp.hooks.hook('authkit:signedIn', (context) => {
    if (context.auth.user.email === 'bob@acme.test') context.returnTo = '/welcome'
  })
})
