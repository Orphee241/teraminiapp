import crypto from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'
import { GET, POST } from '../api/teradoc/cv/[id]/pdf/route'

const { authenticateMock, sameOriginMock, rateLimitMock, getCvDocumentMock, markCvGeneratedMock, renderCvPdfMock } = vi.hoisted(() => ({
  authenticateMock: vi.fn(async () => ({ user: { id: 123456789 } })),
  sameOriginMock: vi.fn(() => null as Response | null),
  rateLimitMock: vi.fn(async () => ({ available: true, allowed: true })),
  getCvDocumentMock: vi.fn(async () => ({ payload: { fullName: 'Aline Mba' } })),
  markCvGeneratedMock: vi.fn(async () => true),
  renderCvPdfMock: vi.fn(() => new Uint8Array([37, 80, 68, 70, 45, 49, 46, 52])),
}))

vi.mock('../api/_auth', () => ({ authenticate: authenticateMock, requireSameOrigin: sameOriginMock }))
vi.mock('../../lib/request-security', () => ({ enforcePersistentRateLimit: rateLimitMock }))
vi.mock('../../modules/teradoc/server/repository', () => ({ getCvDocument: getCvDocumentMock, markCvGenerated: markCvGeneratedMock, renderCvPdf: renderCvPdfMock }))

const originalEnv = Object.fromEntries(['TELEGRAM_BOT_TOKEN', 'TERAMINI_ADMIN_SESSION_SECRET', 'PUBLIC_APP_ORIGIN'].map(key => [key, process.env[key]]))
const id = '11111111-1111-4111-8111-111111111111'
const routeParams = { params: Promise.resolve({ id }) }
const base = `https://app.terainterface.com/api/teradoc/cv/${id}/pdf`

beforeEach(() => {
  process.env.TELEGRAM_BOT_TOKEN = 'test-bot-token'
  process.env.TERAMINI_ADMIN_SESSION_SECRET = 'test-admin-session-secret-with-enough-entropy'
  process.env.PUBLIC_APP_ORIGIN = 'https://app.terainterface.com'
})

afterEach(() => {
  for (const [key, value] of Object.entries(originalEnv)) {
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

function signedInitData() {
  const data = new URLSearchParams({ auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify({ id: 123456789 }) })
  const entries: [string, string][] = []
  data.forEach((value, key) => entries.push([key, value]))
  const check = entries.sort(([a], [b]) => a.localeCompare(b)).map(([key, value]) => `${key}=${value}`).join('\n')
  const secret = Uint8Array.from(crypto.createHmac('sha256', 'WebAppData').update(process.env.TELEGRAM_BOT_TOKEN!).digest())
  data.set('hash', crypto.createHmac('sha256', secret).update(check).digest('hex'))
  return data.toString()
}

describe('owner-scoped TeraDoc CV downloads', () => {
  it('issues a short-lived HTTPS ticket usable by Telegram native download without Telegram headers', async () => {
    const ticketResponse = await POST(new NextRequest(base, { method: 'POST', headers: { origin: 'https://app.terainterface.com', 'x-telegram-init-data': signedInitData() } }), routeParams)
    expect(ticketResponse.status).toBe(200)
    const { url } = await ticketResponse.json()
    const parsed = new URL(url)
    expect(parsed.origin).toBe('https://app.terainterface.com')
    expect(parsed.searchParams.get('owner_telegram_id')).toBe('123456789')
    expect(parsed.searchParams.get('download_ticket')).toMatch(/^\d{10}\.[a-f0-9]{64}$/)
    expect(getCvDocumentMock).toHaveBeenCalledWith('123456789', id)

    const response = await GET(new NextRequest(url), routeParams)
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('application/pdf')
    expect(response.headers.get('content-disposition')).toContain('attachment')
    expect(response.headers.get('access-control-allow-origin')).toBe('https://web.telegram.org')
    expect(response.headers.get('content-length')).toBe('8')
    expect(Buffer.from(await response.arrayBuffer())).toEqual(Buffer.from('%PDF-1.4'))
    expect(markCvGeneratedMock).toHaveBeenCalledWith('123456789', id)
  })

  it('rejects an invalid or tampered native download ticket', async () => {
    const request = new NextRequest(`${base}?owner_telegram_id=123456789&download_ticket=9999999999.${'a'.repeat(64)}`)
    const response = await GET(request, routeParams)
    expect(response.status).toBe(401)
    expect(getCvDocumentMock).not.toHaveBeenCalled()
  })

  it('still supports authenticated PDF downloads for browsers', async () => {
    const request = new NextRequest(base, { headers: { 'x-telegram-init-data': signedInitData() } })
    const response = await GET(request, routeParams)
    expect(response.status).toBe(200)
    expect(response.headers.get('content-disposition')).toContain('attachment')
  })
})
