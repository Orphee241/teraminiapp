import { afterEach, describe, expect, it, vi } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'
import { DELETE } from '../api/teradoc/cv/route'

const { authenticateMock, requireSameOriginMock, rateLimitMock, deleteCvDocumentsMock } = vi.hoisted(() => ({
  authenticateMock: vi.fn(async () => ({ user: { id: '123456789' } })),
  requireSameOriginMock: vi.fn(() => null as Response | null),
  rateLimitMock: vi.fn(async () => ({ available: true, allowed: true })),
  deleteCvDocumentsMock: vi.fn(async (_owner: string, ids: string[]) => ids),
}))

vi.mock('../api/_auth', () => ({ authenticate: authenticateMock, requireSameOrigin: requireSameOriginMock }))
vi.mock('../../lib/request-security', () => ({ enforcePersistentRateLimit: rateLimitMock }))
vi.mock('../../modules/teradoc/server/repository', () => ({ deleteCvDocuments: deleteCvDocumentsMock, createCvDraft: vi.fn(), listCvDocuments: vi.fn() }))

const idOne = '11111111-1111-4111-8111-111111111111'
const idTwo = '22222222-2222-4222-8222-222222222222'
const request = (body: unknown) => new NextRequest('https://app.terainterface.com/api/teradoc/cv', {
  method: 'DELETE', headers: { origin: 'https://app.terainterface.com', 'content-type': 'application/json' }, body: JSON.stringify(body),
})

afterEach(() => vi.clearAllMocks())

describe('TeraDoc CV deletion API', () => {
  it('deletes only validated IDs under the authenticated owner and reports the exact deleted IDs', async () => {
    const response = await DELETE(request({ ids: [idOne, idTwo] }))
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ success: true, deletedIds: [idOne, idTwo] })
    expect(deleteCvDocumentsMock).toHaveBeenCalledWith('123456789', [idOne, idTwo])
    expect(rateLimitMock).toHaveBeenCalledWith('123456789', 'teradoc-cv-delete', 10, 300, 60 * 60_000)
  })

  it('rejects malformed, empty, and oversized selections without touching storage', async () => {
    expect((await DELETE(request({ ids: ['not-a-uuid'] }))).status).toBe(400)
    expect((await DELETE(request({ ids: [] }))).status).toBe(400)
    expect((await DELETE(request({ ids: Array.from({ length: 101 }, (_, index) => `${String(index).padStart(8, '0')}-1111-4111-8111-111111111111`) }))).status).toBe(400)
    expect(deleteCvDocumentsMock).not.toHaveBeenCalled()
  })

  it('requires same-origin requests and authenticated owner before deleting', async () => {
    requireSameOriginMock.mockReturnValueOnce(NextResponse.json({ error: 'origin denied' }, { status: 403 }))
    expect((await DELETE(request({ ids: [idOne] }))).status).toBe(403)
    requireSameOriginMock.mockReturnValue(null)
    authenticateMock.mockResolvedValueOnce({ response: NextResponse.json({ error: 'unauthorized' }, { status: 401 }) } as never)
    expect((await DELETE(request({ ids: [idOne] }))).status).toBe(401)
    expect(deleteCvDocumentsMock).not.toHaveBeenCalled()
  })

  it('does not claim a complete deletion when a selected ID is not owned or no longer exists', async () => {
    deleteCvDocumentsMock.mockResolvedValueOnce([idOne])
    const response = await DELETE(request({ ids: [idOne, idTwo] }))
    expect(response.status).toBe(404)
    expect(await response.json()).toMatchObject({ deletedIds: [idOne] })
  })
})
