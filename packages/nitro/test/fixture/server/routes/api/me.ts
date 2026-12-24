import { defineHandler } from 'nitro/h3'
import { requireAuth } from '../../../../../src/runtime/server'

export default defineHandler(async (event) => {
  const auth = await requireAuth(event)
  return { id: auth.user.id, organizationId: auth.organizationId ?? null, role: auth.role ?? null }
})
