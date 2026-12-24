declare module '#authkit/config' {
  import type { AuthRule } from 'authkit-server'
  import type { ResolvedAuthKitNitroOptions } from '../index'

  export const options: ResolvedAuthKitNitroOptions
  export const rules: Record<string, AuthRule>
}
