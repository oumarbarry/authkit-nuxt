# AuthKit for Nuxt, Nitro and fetch servers

[WorkOS AuthKit](https://workos.com/docs/authkit) for the Nuxt and Nitro ecosystem, and for servers built on the standard `Request`.

| Package | For |
| --- | --- |
| [`authkit-nuxt`](./packages/nuxt) | Nuxt apps: routes, route rules, `useAuth()`, server utilities, hooks. |
| [`authkit-nitro`](./packages/nitro) | Nitro 3 servers: routes, route rules, server utilities, hooks. |
| [`authkit-h3`](./packages/h3) | h3 v2 apps. |
| [`authkit-hono`](./packages/hono) | Hono apps, on any runtime. |
| [`authkit-elysia`](./packages/elysia) | Elysia apps. |
| [`authkit-server`](./packages/server) | The framework-free core: h3 v1 and v2, Nitro 2, any `Request`. |

All are built on [`authkit-server`](./packages/server), itself on [`@workos/authkit-session`](https://github.com/workos/authkit-session).

## Development

```bash
pnpm install
pnpm dev:prepare
```

Run the playground against a local WorkOS emulator, no account needed:

```bash
cp playground/.env.example playground/.env
pnpm emulator   # terminal 1, WorkOS on localhost:4100
pnpm dev        # terminal 2, the app on localhost:3000
```

The emulator seeds three users: `alice@acme.test` (admin, two organizations), `bob@acme.test` (member) and `carol@acme.test` (impersonated, shows the banner).

Checks:

```bash
pnpm lint
pnpm typecheck
pnpm test        # unit and end-to-end tests, against the emulator
pnpm build
```

## License

MIT
