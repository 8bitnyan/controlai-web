import { describe, expect, it, vi } from 'vitest'
import { resolveInstanceForOrg } from '../resolve-instance-for-org'

function makePrisma() {
  return {
    controlaiInstance: {
      findFirst: vi.fn(),
    },
    organization: {
      findFirst: vi.fn(),
    },
  } as any
}

describe('resolveInstanceForOrg', () => {
  it('returns the organization own instance when present', async () => {
    const prisma = makePrisma()
    const own = { id: 'inst-own' }
    prisma.controlaiInstance.findFirst.mockResolvedValueOnce(own)

    const out = await resolveInstanceForOrg('org-1', prisma)

    expect(out).toEqual(own)
    expect(prisma.controlaiInstance.findFirst).toHaveBeenNthCalledWith(1, {
      where: { orgId: 'org-1', legacy: false },
      orderBy: { createdAt: 'asc' },
    })
    expect(prisma.organization.findFirst).not.toHaveBeenCalled()
  })

  it('falls back to system admin organization instance', async () => {
    const prisma = makePrisma()
    prisma.controlaiInstance.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 'inst-admin' })
    prisma.organization.findFirst.mockResolvedValueOnce({ id: 'admin-org' })

    const out = await resolveInstanceForOrg('org-1', prisma)

    expect(out).toEqual({ id: 'inst-admin' })
    expect(prisma.organization.findFirst).toHaveBeenCalledWith({
      where: { isSystemAdmin: true },
    })
    expect(prisma.controlaiInstance.findFirst).toHaveBeenNthCalledWith(2, {
      where: { orgId: 'admin-org', legacy: false },
      orderBy: { createdAt: 'asc' },
    })
  })

  it('returns null when no system admin organization exists', async () => {
    const prisma = makePrisma()
    prisma.controlaiInstance.findFirst.mockResolvedValueOnce(null)
    prisma.organization.findFirst.mockResolvedValueOnce(null)

    const out = await resolveInstanceForOrg('org-1', prisma)

    expect(out).toBeNull()
    expect(prisma.controlaiInstance.findFirst).toHaveBeenCalledTimes(1)
  })

  it('returns null when admin organization has no non-legacy instance', async () => {
    const prisma = makePrisma()
    prisma.controlaiInstance.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce(null)
    prisma.organization.findFirst.mockResolvedValueOnce({ id: 'admin-org' })

    const out = await resolveInstanceForOrg('org-1', prisma)

    expect(out).toBeNull()
    expect(prisma.controlaiInstance.findFirst).toHaveBeenNthCalledWith(2, {
      where: { orgId: 'admin-org', legacy: false },
      orderBy: { createdAt: 'asc' },
    })
  })
})
