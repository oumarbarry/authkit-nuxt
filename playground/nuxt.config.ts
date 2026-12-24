export default defineNuxtConfig({
  modules: ['authkit-nuxt'],
  css: ['~/assets/main.css'],
  routeRules: {
    '/dashboard/**': { authkit: true },
    '/admin/**': { authkit: { role: 'admin' } },
    '/api/admin/**': { authkit: { role: 'admin' } },
    '/spa': { ssr: false, authkit: true },
    '/cached': { swr: 60 },
  },
  compatibilityDate: 'latest',
  authkit: {
    clientAccessToken: true,
    redirects: { afterSignIn: '/dashboard', error: '/auth/error' },
  },
})
