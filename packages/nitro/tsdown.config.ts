import { defineConfig } from 'tsdown'

export default defineConfig({
  entry: ['src/index.ts', 'src/runtime/server.ts', 'src/runtime/middleware.ts', 'src/runtime/plugin.ts', 'src/runtime/routes.ts'],
  format: 'esm',
  dts: true,
  platform: 'node',
  // Resolved by Nitro when it bundles the app.
  external: [/^#authkit\//, /^nitro(\/|$)/],
})
