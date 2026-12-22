import authkit from '../../../src/module.ts'

export default defineNuxtConfig({
  modules: [authkit],
  routeRules: {
    '/account/**': { authkit: true },
    '/admin/**': { authkit: { role: 'admin' } },
    '/api/admin/**': { authkit: { role: 'admin' } },
    '/login': { authkit: 'guest' },
    '/cached': { swr: 60 },
  },
  compatibilityDate: 'latest',
  authkit: {
    clientAccessToken: true,
    redirects: { afterSignIn: '/account' },
  },
})
