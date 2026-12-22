import { defineEventHandler } from 'nuxt/server'

export default defineEventHandler(async (event) => {
  const { user, organizationId, role } = await requireAuth(event)
  return { id: user.id, organizationId, role }
})
