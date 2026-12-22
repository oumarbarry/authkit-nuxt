# AuthKit for Nuxt and Nitro

[WorkOS AuthKit](https://workos.com/docs/authkit) for the Vue and Nuxt ecosystem.

| Package | For |
| --- | --- |
| [`nuxt-authkit`](./packages/nuxt) | Nuxt apps: routes, route rules, `useAuth()`, server utilities, hooks. |
| [`h3-authkit`](./packages/h3) | Nitro and h3 servers without Nuxt, on h3 v1 or v2. |

Both are built on [`@workos/authkit-session`](https://github.com/workos/authkit-session).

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
