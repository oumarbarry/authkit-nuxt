import guard from '../middleware/authkit'

interface AnyNitroApp {
  /** Nitro 3 (Nuxt 5). */
  h3?: { '~middleware': unknown[] }
  /** Nitro 2 (Nuxt 4). */
  h3App?: { stack: unknown[] }
}

// ponytail: Nitro's own handler lists. The guard goes first in them, so
// `proxy` and `redirect` route rules, which Nitro runs before any middleware,
// cannot answer a request the authkit rule refuses.
export default (nitroApp: AnyNitroApp) => {
  if (nitroApp.h3) nitroApp.h3['~middleware'].unshift(guard)
  else if (nitroApp.h3App) nitroApp.h3App.stack.unshift({ route: '', handler: guard })
  else throw new Error('[authkit-nuxt] no h3 app to guard')
}
