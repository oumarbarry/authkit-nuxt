import { defineEventHandler } from 'nuxt/server'

export default defineEventHandler(async (event) => {
  const { user, organizationId, role, permissions } = await requireAuth(event)

  // Management APIs need the API key. List the user's organizations for the switcher.
  const workos = useWorkOS()
  const { data } = await workos.userManagement.listOrganizationMemberships({ userId: user.id, statuses: ['active'] })
  const memberships = await Promise.all(data.map(async ({ organizationId }) => ({
    organizationId,
    organizationName: (await workos.organizations.getOrganization(organizationId)).name,
  })))
  memberships.sort((a, b) => a.organizationName.localeCompare(b.organizationName))

  return { id: user.id, organizationId, role, permissions, memberships }
})
