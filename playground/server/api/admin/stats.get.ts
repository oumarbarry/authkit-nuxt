export default defineEventHandler(async (event) => {
  const { organizationId } = await requireAuth(event, { role: 'admin' })
  return { organizationId, activeUsers: 42 }
})
