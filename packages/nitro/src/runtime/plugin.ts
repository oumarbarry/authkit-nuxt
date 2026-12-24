import { definePlugin } from 'nitro'
import guard from './middleware'

export default definePlugin((nitroApp) => {
  // ponytail: Nitro's own middleware list. First in it, so `proxy` and
  // `redirect` route rules, which Nitro runs before any middleware, cannot
  // answer a request the authkit rule refuses.
  if (!nitroApp.h3) throw new Error('[authkit-nitro] no h3 app to guard')
  nitroApp.h3['~middleware'].unshift(guard)
})
