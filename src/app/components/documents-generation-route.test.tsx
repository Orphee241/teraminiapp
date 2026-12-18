import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { POST } from '../api/documents/route'

const { authenticateMock, sameOriginMock, roleMock, permissionMock, resolveOwnerMock } = vi.hoisted(() => ({
  authenticateMock: vi.fn(async () => ({ user: { id: 123456789 } })),
  sameOriginMock: vi.fn(() => null as Response | null),
  roleMock: vi.fn(async () => 'admin'),
  permissionMock: vi.fn(async () => null),
  resolveOwnerMock: vi.fn((actor: string) => ({ allowed: true, owner: actor })),
}))

vi.mock('../api/_auth', () => ({ authenticate: authenticateMock, requireSameOrigin: sameOriginMock, userStaffRole: roleMock, effectivePermission: permissionMock }))
vi.mock('../../lib/rate-limit', () => ({ takeRateLimit: vi.fn(() => true) }))
vi.mock('../../modules/documents/server/repository', () => ({ DAILY_FREE_DOCUMENT_LIMITS: { devis: 1, facture: 1 }, DOCUMENT_PACKS: [], resolveDocumentOwner: resolveOwnerMock }))
vi.mock('../../modules/billing/server/billing-repository', () => ({ availableDocumentCredits: vi.fn(), refundDocumentCredit: vi.fn(), reserveDocumentCredit: vi.fn() }))
vi.mock('../../modules/notifications/server/repository', () => ({ enqueueTelegramNotificationForRecipients: vi.fn() }))
vi.mock('../../modules/teams/server/team-repository', () => ({ notificationRecipientsForOwner: vi.fn() }))

const originalEnv = Object.fromEntries(['PUBLIC_APP_ORIGIN', 'TELEGRAM_BOT_TOKEN', 'INVOICE_API_URL', 'INVOICE_API_KEY', 'INVOICE_OWNER_SIGNING_SECRET'].map(key => [key, process.env[key]]))
const id = '123456789'
const url = 'https://app.terainterface.com/api/documents'
const body = {
  document_type: 'facture',
  template_profile: 'client_zero',
  issuer: { name: 'Entreprise test', company: 'Entreprise test', address: 'Essassa', phone: '070000000' },
  client: { name: 'Client test', company: 'Client test', address: 'Essassa', phone: '077187894' },
  items: [{ designation: 'Prestation test', quantity: 1, unit_price: 50000 }],
  currency: 'XAF',
  brand_color: '#D71920',
  vat_applied: false,
  logo_enabled: false,
  persist_crm: true,
  idempotency_key: 'miniapp-facture-unique-test-01',
}

function request() {
  return new NextRequest(url, {
    method: 'POST',
    headers: { origin: 'https://app.terainterface.com', 'content-type': 'application/json', 'x-telegram-init-data': 'validated-in-test' },
    body: JSON.stringify(body),
  })
}

beforeEach(() => {
  process.env.PUBLIC_APP_ORIGIN = 'https://app.terainterface.com'
  process.env.TELEGRAM_BOT_TOKEN = 'telegram-test-token'
  process.env.INVOICE_API_URL = 'https://invoice-api.internal'
  process.env.INVOICE_API_KEY = 'invoice-test-key'
  process.env.INVOICE_OWNER_SIGNING_SECRET = 'test-owner-signing-secret-at-least-32-bytes'
})

afterEach(() => {
  for (const [key, value] of Object.entries(originalEnv)) {
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('document creation proxy', () => {
  it('retries one transient upstream connection failure with the same idempotent request', async () => {
    const fetchMock = vi.fn()
      .mockRejectedValueOnce(new TypeError('fetch failed'))
      .mockResolvedValueOnce(new Response(JSON.stringify({ success: true, number: 'FAC-TEST', document_id: 42 }), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)

    const response = await POST(request())

    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ success: true, number: 'FAC-TEST' })
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(fetchMock.mock.calls[0][0]).toBe('https://invoice-api.internal/v1/documents')
    expect(fetchMock.mock.calls[1][0]).toBe(fetchMock.mock.calls[0][0])
    const first = fetchMock.mock.calls[0][1] as RequestInit
    const retry = fetchMock.mock.calls[1][1] as RequestInit
    expect(first.body).toBe(retry.body)
    expect((first.headers as Record<string, string>)['x-invoice-owner-nonce']).not.toBe((retry.headers as Record<string, string>)['x-invoice-owner-nonce'])
    expect(JSON.parse(String(retry.body)).idempotency_key).toBe(body.idempotency_key)
  })
})
