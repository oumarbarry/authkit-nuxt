declare module '#authkit/rules' {
  import type { AuthRule } from 'h3-authkit'

  export const rules: Record<string, AuthRule>
  export const sensitive: boolean
}
