declare module '#authkit/rules' {
  import type { AuthRule } from 'authkit-h3'

  export const rules: Record<string, AuthRule>
  export const sensitive: boolean
}
