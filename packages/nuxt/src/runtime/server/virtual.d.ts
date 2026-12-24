declare module '#authkit/rules' {
  import type { AuthRule } from 'authkit-server'

  export const rules: Record<string, AuthRule>
  export const sensitive: boolean
}
